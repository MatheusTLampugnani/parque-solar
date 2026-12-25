import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Camera,
  CheckCircle2,
  Circle,
  Crosshair,
  Gamepad2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import { BuildToolbar } from './components/BuildToolbar';
import { FinancePanel } from './components/FinancePanel';
import { InspectorPanel } from './components/InspectorPanel';
import { MissionsPanel } from './components/MissionsPanel';
import { PauseModal } from './components/PauseModal';
import { ProgressionPanel } from './components/ProgressionPanel';
import { ReviewsPanel } from './components/ReviewsPanel';
import { StaffAndUpgradesPanel } from './components/StaffAndUpgradesPanel';
import { CloudUserInfo, TitleScreen } from './components/TitleScreen';
import { TopHud } from './components/TopHud';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { sound } from './game/audio';
import {
  ALL_RIDE_KINDS,
  ALL_SCENERY_KINDS,
  ALL_SERVICE_KINDS,
  BUILDING_CATALOG,
  ENTRANCE_PRICE_MAX,
  ENTRANCE_PRICE_MIN,
  getBuildingName,
  getPlotForTile,
  isRideKind,
  isSceneryKind,
  STAFF_CATALOG,
} from './game/catalog';
import {
  activateFocusedScopeButton,
  cycleScopeTab,
  detectGamepadFamily,
  GamepadFamily,
  GamepadManager,
  getGamepadLabels,
  GP_BTN,
  navigateScopeButtons,
  RumblePreset,
  scrollScopeContainer,
} from './game/gamepad';
import { tileKey } from './game/pathfinding';
import {
  Camera3DState,
  createDefaultCamera3D,
  orbitCamera3D,
  panCamera3D,
  ParkScene3D,
  zoomCamera3D,
} from './game/renderer3d';
import { ParkSimulation } from './game/simulation';
import {
  deleteSlotData,
  flushCloudSaves,
  listSaveSlots,
  onSaveStatus,
  setCloudUserId,
  signInWithGoogle,
  signOutCloud,
  syncAllSlotsWithCloud,
} from './game/storage';
import {
  BuildableKind,
  BuildingRotation,
  GameMode,
  GameScreen,
  GameSpeed,
  GridPoint,
  HudSnapshot,
  PathStyle,
  ResearchKey,
  SaveSlotSummary,
  ServiceUpgradeKey,
  StaffRole,
  ToolbarCategory,
  ToolId,
} from './game/types';

type RightDrawerKind = 'none' | 'reviews' | 'staff' | 'levels' | 'finance' | 'missions';

export default function App() {
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const scene3dRef = useRef<ParkScene3D | null>(null);
  const simRef = useRef<ParkSimulation | null>(null);
  if (!simRef.current) {
    simRef.current = new ParkSimulation();
  }

  const camera3dRef = useRef<Camera3DState>(createDefaultCamera3D());
  const screenRef = useRef<GameScreen>('TITLE_MENU');
  const toolRef = useRef<ToolId>('select');
  const categoryRef = useRef<ToolbarCategory>('ride');
  const movingBuildingIdRef = useRef<string | null>(null);
  const placementRotationRef = useRef<BuildingRotation>(0);
  const pathStyleRef = useRef<PathStyle>('stone');
  const hoverTileRef = useRef<GridPoint | null>(null);
  const heldKeysRef = useRef<Set<string>>(new Set());

  const pointerRef = useRef<{
    isDown: boolean;
    button: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    dragged: boolean;
    mode: 'none' | 'pan' | 'orbit' | 'paint' | 'place' | 'move_drag';
    lastPaintedKey: string;
  }>({
    isDown: false,
    button: 0,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    dragged: false,
    mode: 'none',
    lastPaintedKey: '',
  });
  const moveStartedOnDownRef = useRef(false);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    centerX: number;
    centerY: number;
    angle: number;
  } | null>(null);

  const [screen, setScreen] = useState<GameScreen>('TITLE_MENU');
  const [followingVisitorId, setFollowingVisitorId] = useState<string | null>(null);
  const followingVisitorIdRef = useRef<string | null>(null);
  const [ridingBuildingId, setRidingBuildingId] = useState<string | null>(null);
  const ridingBuildingIdRef = useRef<string | null>(null);
  const [photoMode, setPhotoMode] = useState(false);
  const [tutorialDismissed, setTutorialDismissed] = useState(false);
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [activeCategory, setActiveCategory] = useState<ToolbarCategory>('ride');
  const [movingBuildingId, setMovingBuildingId] = useState<string | null>(null);
  const [placementRotation, setPlacementRotation] = useState<BuildingRotation>(0);
  const [pathStyle, setPathStyle] = useState<PathStyle>('stone');
  const [rightDrawer, setRightDrawer] = useState<RightDrawerKind>('none');
  const [muted, setMuted] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [eventExpanded, setEventExpanded] = useState(false);
  const [saveSlots, setSaveSlots] = useState<SaveSlotSummary[]>(() => listSaveSlots());
  const [cloudUser, setCloudUser] = useState<CloudUserInfo | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(() => simRef.current!.getHudSnapshot());
  const [titleSelectedSlot, setTitleSelectedSlot] = useState<number>(
    () => listSaveSlots().find((s) => s.exists)?.slot ?? 1
  );
  const [graphicsError, setGraphicsError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(
    () => typeof navigator === 'undefined' || navigator.onLine
  );
  const [showBackOnline, setShowBackOnline] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [gamepadConnected, setGamepadConnected] = useState<boolean>(false);
  const [gamepadActive, setGamepadActive] = useState<boolean>(false);
  const [gamepadFamily, setGamepadFamily] = useState<GamepadFamily>('generic');

  const gamepadManagerRef = useRef<GamepadManager>(new GamepadManager());
  const gamepadActiveRef = useRef<boolean>(false);
  const rightDrawerRef = useRef<RightDrawerKind>('none');
  const titleSelectedSlotRef = useRef<number>(titleSelectedSlot);
  const lastMousePosRef = useRef<{ x: number; y: number } | null>(null);
  const lastLevelUpLevelRef = useRef<number | null>(null);

  useEffect(() => {
    rightDrawerRef.current = rightDrawer;
  }, [rightDrawer]);

  useEffect(() => {
    titleSelectedSlotRef.current = titleSelectedSlot;
  }, [titleSelectedSlot]);

  // Celebratory 3D fireworks & subtle rumble on level-up
  useEffect(() => {
    const lvl = hud.recentLevelUp?.level ?? null;
    if (lvl !== null && lvl !== lastLevelUpLevelRef.current) {
      scene3dRef.current?.triggerFireworks(
        camera3dRef.current.targetX,
        camera3dRef.current.targetZ
      );
      if (gamepadActiveRef.current) {
        gamepadManagerRef.current.rumble('levelup');
      }
    }
    lastLevelUpLevelRef.current = lvl;
  }, [hud.recentLevelUp]);

  const deactivateGamepadMode = useCallback(() => {
    if (gamepadActiveRef.current) {
      gamepadActiveRef.current = false;
      setGamepadActive(false);
    }
  }, []);

  const saveToastTimerRef = useRef<number | null>(null);

  const syncHud = useCallback(() => {
    if (simRef.current) {
      setHud(simRef.current.getHudSnapshot());
    }
  }, []);

  // Agrupa syncs de arrastar (pintar caminho/demolir tile a tile) em no
  // máximo um snapshot por frame, em vez de um setState por tile pintado.
  const hudSyncRafRef = useRef<number | null>(null);
  const scheduleSyncHud = useCallback(() => {
    if (hudSyncRafRef.current !== null) return;
    hudSyncRafRef.current = window.requestAnimationFrame(() => {
      hudSyncRafRef.current = null;
      syncHud();
    });
  }, [syncHud]);

  useEffect(
    () => () => {
      if (hudSyncRafRef.current !== null) {
        window.cancelAnimationFrame(hudSyncRafRef.current);
      }
    },
    []
  );

  const refreshSlots = useCallback(() => {
    setSaveSlots(listSaveSlots());
  }, []);

  // Dedup de sync de sessão: getSession + onAuthStateChange + visibility
  // chamavam applySessionUser várias vezes para o mesmo usuário (inclusive
  // a cada TOKEN_REFRESHED), gerando "Sincronizando..." e syncs repetidos.
  const cloudUserIdRef = useRef<string | null | undefined>(undefined);
  const cloudSyncInFlightRef = useRef<Promise<void> | null>(null);
  const cloudSyncQueuedRef = useRef<{
    user: { id: string; email?: string; user_metadata?: Record<string, unknown> };
  } | null>(null);
  const lastCloudSyncAtRef = useRef(0);
  const cloudSyncFailedRef = useRef(false);
  const applySessionUserRef = useRef<
    | ((
        user: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null,
        options?: { force?: boolean }
      ) => Promise<void>)
    | null
  >(null);

  useEffect(() => {
    if (!supabase) return;
    const sb = supabase;
    let active = true;

    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthErr =
      searchParams.get('error_description') ||
      hashParams.get('error_description') ||
      searchParams.get('error') ||
      hashParams.get('error');
    if (oauthErr) {
      setCloudError(`Erro no login Google: ${oauthErr}`);
      window.history.replaceState({}, document.title, window.location.pathname);
    }

    type SessionUser = {
      id: string;
      email?: string;
      user_metadata?: Record<string, unknown>;
    };

    const runSync = async (user: SessionUser): Promise<void> => {
      setCloudSyncing(true);
      const syncRes = await syncAllSlotsWithCloud(user.id);
      lastCloudSyncAtRef.current = Date.now();
      cloudSyncFailedRef.current = Boolean(syncRes.error);
      if (active) {
        setCloudSyncing(false);
        if (syncRes.error) {
          setCloudError(`Erro ao sincronizar saves: ${syncRes.error}`);
        }
        refreshSlots();
        if (window.location.hash.includes('access_token=') || window.location.search.includes('code=')) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    };

    const applySessionUser = async (
      user: SessionUser | null,
      options?: { force?: boolean }
    ): Promise<void> => {
      if (!active) return;
      if (!user) {
        if (cloudUserIdRef.current === null) return; // já deslogado: nada muda
        cloudUserIdRef.current = null;
        cloudSyncQueuedRef.current = null;
        setCloudUserId(null);
        setCloudUser(null);
        setCloudSyncing(false);
        return;
      }

      const metaName =
        typeof user.user_metadata?.full_name === 'string'
          ? user.user_metadata.full_name
          : typeof user.user_metadata?.name === 'string'
            ? user.user_metadata.name
            : undefined;
      const sameUser = cloudUserIdRef.current === user.id;
      cloudUserIdRef.current = user.id;
      setCloudError(null);
      setCloudUser((prev) => {
        const email = user.email ?? (prev?.id === user.id ? prev.email : undefined);
        const name = metaName ?? (prev?.id === user.id ? prev.name : undefined);
        return prev && prev.id === user.id && prev.email === email && prev.name === name
          ? prev
          : { id: user.id, email, name };
      });

      // Mesmo usuário já sincronizado (TOKEN_REFRESHED, INITIAL_SESSION
      // duplicado etc.): não sincroniza de novo. Force (voltar à aba /
      // reconectar) respeita um respiro de 60s, salvo se o último falhou.
      if (sameUser && !cloudSyncFailedRef.current) {
        if (!options?.force) return;
        if (Date.now() - lastCloudSyncAtRef.current < 60_000) return;
      }

      if (cloudSyncInFlightRef.current) {
        // Sync em andamento: mesmo usuário espera o atual; usuário diferente
        // entra na fila (só o mais recente importa).
        if (sameUser) return cloudSyncInFlightRef.current;
        cloudSyncQueuedRef.current = { user };
        return cloudSyncInFlightRef.current;
      }

      const task = (async () => {
        await runSync(user);
        const queued = cloudSyncQueuedRef.current;
        cloudSyncQueuedRef.current = null;
        if (queued && queued.user.id !== user.id && active) {
          await runSync(queued.user);
        }
      })();
      cloudSyncInFlightRef.current = task;
      try {
        await task;
      } finally {
        if (cloudSyncInFlightRef.current === task) {
          cloudSyncInFlightRef.current = null;
        }
      }
    };
    applySessionUserRef.current = applySessionUser;

    void sb.auth.getSession().then(async ({ data, error }) => {
      if (error && active) {
        setCloudError(`Erro de sessão: ${error.message}`);
      }
      if (data.session?.user) {
        void applySessionUser(data.session.user);
        return;
      }
      // Explicit fallback in case OAuth callback tokens/code weren't auto-consumed before getSession()
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      const authCode = searchParams.get('code');
      if (accessToken && refreshToken) {
        const { data: setData, error: setErr } = await sb.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (setErr && active) {
          setCloudError(`Erro ao restaurar login: ${setErr.message}`);
        }
        void applySessionUser(setData.session?.user ?? null);
      } else if (authCode) {
        const { data: exData, error: exErr } = await sb.auth.exchangeCodeForSession(authCode);
        if (exErr && active) {
          setCloudError(`Erro ao validar login: ${exErr.message}`);
        }
        void applySessionUser(exData.session?.user ?? null);
      } else {
        void applySessionUser(null);
      }
    });

    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      // Refresh de token / atualização de perfil não mudam o usuário:
      // nunca disparam sync (só atualizam os dados exibidos, via dedup).
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        if (session?.user && cloudUserIdRef.current === session.user.id) return;
      }
      void applySessionUser(session?.user ?? null);
    });

    const handleVisibilitySync = () => {
      if (document.visibilityState === 'visible' && screenRef.current === 'TITLE_MENU') {
        void sb.auth.getSession().then(({ data }) => {
          if (data.session?.user && active) {
            void applySessionUser(data.session.user, { force: true });
          }
        });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilitySync);

    return () => {
      active = false;
      sub.subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilitySync);
    };
  }, [refreshSlots]);

  const handleSignInGoogle = useCallback(async () => {
    setCloudError(null);
    sound.playClick();
    const res = await signInWithGoogle();
    if (res.error) {
      setCloudError(`Erro ao entrar: ${res.error}`);
    }
  }, []);

  const handleSignOutCloud = useCallback(async () => {
    sound.playClick();
    // signOutCloud faz flush dos pendentes antes de sair; se algo não
    // confirmou, avisa em vez de descartar em silêncio.
    const res = await signOutCloud();
    cloudUserIdRef.current = null;
    setCloudUser(null);
    setCloudError(
      res.ok
        ? null
        : 'Saí da conta, mas um save não confirmou na nuvem. Ele continua neste aparelho; entre de novo para sincronizar.'
    );
  }, []);

  // Erros de save (cloud/local/quota/corrupção) chegam pelo canal de
  // status do storage e aparecem nos avisos que já existem.
  useEffect(() => {
    return onSaveStatus((event) => {
      if (event.type === 'cloud-error') {
        setCloudError(event.message);
      } else if (event.type === 'cloud-synced') {
        setCloudError(null);
      } else {
        setSaveFeedback(event.message);
      }
    });
  }, []);

  const flashSaveFeedback = useCallback((msg: string) => {
    setSaveFeedback(msg);
    if (saveToastTimerRef.current) {
      window.clearTimeout(saveToastTimerRef.current);
    }
    saveToastTimerRef.current = window.setTimeout(() => {
      setSaveFeedback(null);
    }, 2200);
  }, []);

  // Indicador offline/online + fila cloud ao reconectar: sem este gatilho,
  // saves pendentes só subiam no próximo autosave/login.
  useEffect(() => {
    let backOnlineTimer: number | null = null;
    const handleOffline = () => {
      setIsOnline(false);
      setShowBackOnline(false);
    };
    const handleOnline = () => {
      setIsOnline(true);
      setShowBackOnline(true);
      if (backOnlineTimer) window.clearTimeout(backOnlineTimer);
      backOnlineTimer = window.setTimeout(() => setShowBackOnline(false), 4000);
      void flushCloudSaves().then((res) => {
        if (res.error) {
          setCloudError(`Erro ao sincronizar saves: ${res.error}`);
        } else if (res.syncedCount > 0) {
          setCloudError(null);
          flashSaveFeedback('Conexão restabelecida — saves sincronizados!');
          refreshSlots();
        }
      });
      // Na tela inicial, reconectar também puxa novidades da nuvem
      // (com o dedup/throttle de applySessionUser).
      const userId = cloudUserIdRef.current;
      if (userId && screenRef.current === 'TITLE_MENU') {
        void applySessionUserRef.current?.({ id: userId }, { force: true });
      }
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (backOnlineTimer) window.clearTimeout(backOnlineTimer);
    };
  }, [flashSaveFeedback, refreshSlots]);

  // Nova versão do service worker esperando: a UI oferece atualizar sem
  // quebrar a sessão aberta (ver main.tsx).
  useEffect(() => {
    const handleUpdate = () => setUpdateAvailable(true);
    window.addEventListener('parque-solar:update-available', handleUpdate);
    return () => window.removeEventListener('parque-solar:update-available', handleUpdate);
  }, []);

  const handleApplyUpdate = useCallback(() => {
    window.dispatchEvent(new CustomEvent('parque-solar:apply-update'));
  }, []);

  const setTool = useCallback(
    (tool: ToolId) => {
      movingBuildingIdRef.current = null;
      setMovingBuildingId(null);
      toolRef.current = tool;
      setActiveTool(tool);
      if (tool !== 'select' && simRef.current) {
        simRef.current.selection = null;
        syncHud();
      }
      sound.playClick();
    },
    [syncHud]
  );

  const handleSelectCategory = useCallback((cat: ToolbarCategory) => {
    categoryRef.current = cat;
    setActiveCategory(cat);
    sound.playClick();
  }, []);

  const handleSelectPathStyle = useCallback((style: PathStyle) => {
    pathStyleRef.current = style;
    setPathStyle(style);
    sound.playClick();
  }, []);

  const handleClickLockedItem = useCallback(
    (unlockLevel: number) => {
      sound.playError();
      if (simRef.current) {
        simRef.current.selection = null;
        syncHud();
      }
      setRightDrawer('levels');
      flashSaveFeedback(`Desbloqueia no Nível ${unlockLevel}`);
    },
    [flashSaveFeedback, syncHud]
  );

  const handleDismissLevelUp = useCallback(() => {
    simRef.current?.dismissLevelUp();
    syncHud();
  }, [syncHud]);

  const startMovingBuilding = useCallback(
    (buildingId: string) => {
      const sim = simRef.current;
      if (!sim) return;
      const b = sim.buildings.find((item) => item.id === buildingId);
      if (!b || b.kind === 'entrance') {
        sound.playError();
        return;
      }
      movingBuildingIdRef.current = b.id;
      setMovingBuildingId(b.id);
      placementRotationRef.current = b.rotation ?? 0;
      setPlacementRotation(b.rotation ?? 0);
      toolRef.current = 'move';
      setActiveTool('move');
      setRightDrawer('none');
      sim.selection = null;
      sound.playClick();
      syncHud();
    },
    [syncHud]
  );

  const cancelMoving = useCallback(() => {
    movingBuildingIdRef.current = null;
    setMovingBuildingId(null);
    toolRef.current = 'select';
    setActiveTool('select');
    sound.playClick();
  }, []);

  const handleRotatePlacementOrSelection = useCallback(() => {
    const sim = simRef.current;
    if (toolRef.current === 'select' && sim?.selection?.type === 'building') {
      if (sim.rotateBuildingById(sim.selection.id)) {
        syncHud();
      }
      return;
    }
    const next = ((placementRotationRef.current + 1) % 4) as BuildingRotation;
    placementRotationRef.current = next;
    setPlacementRotation(next);
    sound.playClick();
  }, [syncHud]);

  const handleRotateBuildingById = useCallback(
    (buildingId: string) => {
      if (simRef.current?.rotateBuildingById(buildingId)) {
        syncHud();
      }
    },
    [syncHud]
  );

  const setScreenMode = useCallback((next: GameScreen) => {
    screenRef.current = next;
    setScreen(next);
  }, []);

  const centerCamera = useCallback((resetRotation = false) => {
    const isShortLandscape = window.innerWidth > window.innerHeight && window.innerHeight <= 540;
    const isSmall = window.innerWidth < 1100 || window.innerHeight < 760;
    const next3d = createDefaultCamera3D();
    if (!resetRotation) {
      next3d.yaw = camera3dRef.current.yaw;
      next3d.pitch = camera3dRef.current.pitch;
    }
    next3d.distance = isShortLandscape ? 24 : isSmall ? 23 : 20;
    camera3dRef.current = next3d;
  }, []);

  const rotateTerrain = useCallback((delta: 1 | -1) => {
    orbitCamera3D(camera3dRef.current, delta * (Math.PI / 4), 0);
    sound.playClick();
  }, []);

  const handleStartNewSlot = useCallback(
    (slot: number, mode: GameMode) => {
      const sim = simRef.current!;
      sim.setupStarterPark(slot, mode);
      sim.saveToStorage(slot);
      refreshSlots();
      movingBuildingIdRef.current = null;
      setMovingBuildingId(null);
      toolRef.current = 'select';
      setActiveTool('select');
      setRightDrawer('none');
      centerCamera(true);
      setScreenMode('PLAYING');
      syncHud();
      sound.playBuildStructure();
      sound.startMusic();
    },
    [centerCamera, refreshSlots, setScreenMode, syncHud]
  );

  const handleContinueSlot = useCallback(
    (slot: number) => {
      const sim = simRef.current!;
      const ok = sim.loadFromStorage(slot);
      if (!ok) {
        sim.setupStarterPark(slot, 'career');
      }
      refreshSlots();
      movingBuildingIdRef.current = null;
      setMovingBuildingId(null);
      toolRef.current = 'select';
      setActiveTool('select');
      setRightDrawer('none');
      centerCamera(true);
      setScreenMode('PLAYING');
      syncHud();
      sound.playClick();
      sound.startMusic();
    },
    [centerCamera, refreshSlots, setScreenMode, syncHud]
  );

  const handleDeleteSlot = useCallback(
    (slot: number) => {
      const cloudPromise = deleteSlotData(slot);
      refreshSlots();
      sound.playClick();
      syncHud();
      void cloudPromise.then((res) => {
        if (!res.ok && res.error) {
          setCloudError(`Erro ao apagar na nuvem: ${res.error}`);
        }
      });
    },
    [refreshSlots, syncHud]
  );

  const handleSetSpeed = useCallback(
    (speed: GameSpeed) => {
      const sim = simRef.current!;
      sim.speed = speed;
      sound.playClick();
      syncHud();
    },
    [syncHud]
  );

  const handleManualSave = useCallback(() => {
    const ok = simRef.current!.saveToStorage();
    refreshSlots();
    sound.playClick();
    syncHud();
    if (!ok) {
      flashSaveFeedback('Erro ao salvar');
      return;
    }
    if (cloudUser) {
      flashSaveFeedback('Salvando na nuvem...');
      void flushCloudSaves().then((res) => {
        if (res.error) {
          setCloudError(`Erro ao salvar na nuvem: ${res.error}`);
          flashSaveFeedback('Salvo local (erro na nuvem)');
        } else {
          setCloudError(null);
          flashSaveFeedback(`Espaço ${simRef.current!.activeSlot} salvo na nuvem!`);
        }
      });
    } else {
      flashSaveFeedback(`Espaço ${simRef.current!.activeSlot} salvo localmente`);
    }
  }, [cloudUser, flashSaveFeedback, refreshSlots, syncHud]);

  const handleToggleMute = useCallback(() => {
    const nowMuted = sound.toggleMute();
    setMuted(nowMuted);
  }, []);

  const handleOpenEntrance = useCallback(() => {
    const sim = simRef.current!;
    const entrance = sim.getEntrance();
    movingBuildingIdRef.current = null;
    setMovingBuildingId(null);
    toolRef.current = 'select';
    setActiveTool('select');
    setRightDrawer('none');
    sim.selection = { type: 'building', id: entrance.id };
    sound.playClick();
    syncHud();
  }, [syncHud]);

  const handleToggleDrawer = useCallback(
    (drawer: Exclude<RightDrawerKind, 'none'>) => {
      const next = rightDrawerRef.current === drawer ? 'none' : drawer;
      if (next !== 'none' && simRef.current) {
        simRef.current.selection = null;
        syncHud();
      }
      setRightDrawer(next);
      sound.playClick();
    },
    [syncHud]
  );

  const handleChangePrice = useCallback(
    (buildingId: string, newPrice: number) => {
      simRef.current!.setBuildingPrice(buildingId, newPrice);
      sound.playClick();
      syncHud();
    },
    [syncHud]
  );

  const handleChangeEntrancePrice = useCallback(
    (newPrice: number) => {
      const sim = simRef.current!;
      const entrance = sim.getEntrance();
      sim.setBuildingPrice(entrance.id, newPrice);
      sound.playClick();
      syncHud();
    },
    [syncHud]
  );

  const handleChangeGroupPrice = useCallback(
    (kind: BuildableKind, newPrice: number) => {
      simRef.current!.setCategoryKindPrice(kind, newPrice);
      sound.playClick();
      syncHud();
    },
    [syncHud]
  );

  const handleApplyFairPricesAll = useCallback(() => {
    simRef.current!.applyFairPricesAll();
    sound.playBuildStructure();
    flashSaveFeedback('Todos os preços ajustados!');
    syncHud();
  }, [flashSaveFeedback, syncHud]);

  const handleRepairBuilding = useCallback(
    (buildingId: string) => {
      simRef.current!.repairBuilding(buildingId);
      syncHud();
    },
    [syncHud]
  );

  const handleRestockBuilding = useCallback(
    (buildingId: string) => {
      simRef.current!.restockBuilding(buildingId);
      syncHud();
    },
    [syncHud]
  );

  const handleUpgradeBuilding = useCallback(
    (buildingId: string) => {
      simRef.current!.upgradeBuilding(buildingId);
      syncHud();
    },
    [syncHud]
  );

  const handleDemolishSelected = useCallback(
    (buildingId: string) => {
      simRef.current!.demolishBuildingById(buildingId);
      syncHud();
    },
    [syncHud]
  );

  const handleHireStaff = useCallback(
    (role: StaffRole) => {
      simRef.current!.hireStaff(role);
      syncHud();
    },
    [syncHud]
  );

  const handleFireStaff = useCallback(
    (id: string) => {
      simRef.current!.fireStaff(id);
      syncHud();
    },
    [syncHud]
  );

  const handleUpgradeService = useCallback(
    (key: ServiceUpgradeKey) => {
      simRef.current!.upgradeService(key);
      syncHud();
    },
    [syncHud]
  );

  const handleBuyResearch = useCallback(
    (key: ResearchKey) => {
      if (simRef.current!.buyResearch(key)) {
        refreshSlots();
        syncHud();
      }
    },
    [refreshSlots, syncHud]
  );

  const handleActivatePrestige = useCallback(() => {
    if (simRef.current!.activatePrestige()) {
      refreshSlots();
      centerCamera(true);
      flashSaveFeedback('Prestígio ativado! +15% Receita e XP');
      syncHud();
    }
  }, [centerCamera, flashSaveFeedback, refreshSlots, syncHud]);

  const handleToggleFollowVisitor = useCallback(
    (visitorId: string) => {
      if (followingVisitorIdRef.current === visitorId) {
        followingVisitorIdRef.current = null;
        setFollowingVisitorId(null);
        camera3dRef.current.pitch = 0.78;
        camera3dRef.current.distance = 18;
      } else {
        ridingBuildingIdRef.current = null;
        setRidingBuildingId(null);
        followingVisitorIdRef.current = visitorId;
        setFollowingVisitorId(visitorId);
        camera3dRef.current.pitch = 0.28;
        camera3dRef.current.distance = 3.8;
        if (simRef.current) {
          simRef.current.selection = null;
          syncHud();
        }
      }
      sound.playClick();
    },
    [syncHud]
  );

  const handleToggleRideCamera = useCallback(
    (buildingId: string) => {
      if (ridingBuildingIdRef.current === buildingId) {
        ridingBuildingIdRef.current = null;
        setRidingBuildingId(null);
      } else {
        followingVisitorIdRef.current = null;
        setFollowingVisitorId(null);
        ridingBuildingIdRef.current = buildingId;
        setRidingBuildingId(buildingId);
        if (simRef.current) {
          simRef.current.selection = null;
          syncHud();
        }
      }
      sound.playClick();
    },
    [syncHud]
  );

  const handleBuyPlot = useCallback(
    (plotId: string) => {
      if (simRef.current!.buyPlot(plotId)) {
        flashSaveFeedback('Novo terreno desbloqueado!');
        syncHud();
      } else {
        sound.playError();
      }
    },
    [flashSaveFeedback, syncHud]
  );

  const handleClaimMission = useCallback(
    (missionId: string) => {
      if (simRef.current!.claimMission(missionId)) {
        flashSaveFeedback('Recompensa resgatada!');
        syncHud();
      }
    },
    [flashSaveFeedback, syncHud]
  );

  const handleBackToTitle = useCallback(() => {
    const sim = simRef.current!;
    sim.saveToStorage();
    void flushCloudSaves();
    refreshSlots();
    sim.setupDemoPark();
    movingBuildingIdRef.current = null;
    setMovingBuildingId(null);
    toolRef.current = 'select';
    setActiveTool('select');
    setRightDrawer('none');
    setScreenMode('TITLE_MENU');
    syncHud();
  }, [refreshSlots, setScreenMode, syncHud]);

  const adjustZoom = useCallback((delta: number) => {
    zoomCamera3D(camera3dRef.current, -delta * 16);
  }, []);

  const handleSignInGoogleClick = useCallback(() => {
    void handleSignInGoogle();
  }, [handleSignInGoogle]);
  const handleSignOutCloudClick = useCallback(() => {
    void handleSignOutCloud();
  }, [handleSignOutCloud]);
  const handleToggleFinance = useCallback(
    () => handleToggleDrawer('finance'),
    [handleToggleDrawer]
  );
  const handleToggleMissions = useCallback(
    () => handleToggleDrawer('missions'),
    [handleToggleDrawer]
  );
  const handleToggleLevels = useCallback(
    () => handleToggleDrawer('levels'),
    [handleToggleDrawer]
  );
  const handleToggleStaff = useCallback(
    () => handleToggleDrawer('staff'),
    [handleToggleDrawer]
  );
  const handleToggleReviews = useCallback(
    () => handleToggleDrawer('reviews'),
    [handleToggleDrawer]
  );
  const handleCloseDrawer = useCallback(() => setRightDrawer('none'), []);
  const handleCloseInspector = useCallback(() => {
    if (simRef.current) simRef.current.selection = null;
    syncHud();
  }, [syncHud]);
  const handleOpenMenu = useCallback(() => {
    sound.playClick();
    setScreenMode(screenRef.current === 'PAUSED' ? 'PLAYING' : 'PAUSED');
  }, [setScreenMode]);
  const handleResume = useCallback(() => {
    sound.playClick();
    setScreenMode('PLAYING');
  }, [setScreenMode]);
  const handleNewParkActiveSlot = useCallback(
    (mode: GameMode) => handleStartNewSlot(simRef.current!.activeSlot, mode),
    [handleStartNewSlot]
  );

  // Cena 3D com fallback amigável: sem WebGL (ou com contexto perdido) o
  // jogador vê uma explicação em pt-BR com botão de recarregar, nunca uma
  // tela branca silenciosa — nem na tela inicial.
  useEffect(() => {
    const canvas = canvas3dRef.current;
    if (!canvas) return;
    let scene3d: ParkScene3D | null = null;

    const createScene = (): boolean => {
      try {
        scene3d = new ParkScene3D(canvas);
        scene3dRef.current = scene3d;
        scene3d.resize(window.innerWidth, window.innerHeight);
        setGraphicsError(null);
        return true;
      } catch (err) {
        console.error('Falha ao iniciar o WebGL do Parque Solar:', err);
        scene3d = null;
        scene3dRef.current = null;
        setGraphicsError(
          'Não conseguimos iniciar os gráficos 3D (WebGL) neste aparelho/navegador.'
        );
        return false;
      }
    };

    const handleContextLost = (event: Event) => {
      // preventDefault permite o navegador restaurar o contexto depois.
      event.preventDefault();
      setGraphicsError(
        'Os gráficos 3D foram interrompidos pelo aparelho (contexto WebGL perdido).'
      );
    };
    const handleContextRestored = () => {
      // Recria a cena sobre o contexto restaurado; se falhar, o fallback
      // com botão de recarregar continua na tela.
      try {
        scene3d?.dispose();
      } catch {
        /* contexto já morto: nada a descartar */
      }
      scene3d = null;
      scene3dRef.current = null;
      createScene();
    };

    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);
    createScene();

    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      try {
        scene3d?.dispose();
      } catch {
        /* dispose em contexto morto não pode derrubar a UI */
      }
      if (scene3dRef.current === scene3d) {
        scene3dRef.current = null;
      }
    };
  }, []);

  // Always-fresh action bridge for the 60fps Gamepad polling loop
  const gamepadActionsRef = useRef<{
    setTool: (tool: ToolId) => void;
    handleSelectCategory: (cat: ToolbarCategory) => void;
    handleSelectPathStyle: (style: PathStyle) => void;
    handleRotatePlacementOrSelection: () => void;
    rotateTerrain: (delta: 1 | -1) => void;
    centerCamera: (resetRotation?: boolean) => void;
    handleSetSpeed: (speed: GameSpeed) => void;
    handleOpenEntrance: () => void;
    handleToggleDrawer: (drawer: Exclude<RightDrawerKind, 'none'>) => void;
    handleContinueSlot: (slot: number) => void;
    handleStartNewSlot: (slot: number, mode: GameMode) => void;
    setScreenMode: (next: GameScreen) => void;
    cancelMoving: () => void;
    handleDismissLevelUp: () => void;
    handleChangePrice: (buildingId: string, newPrice: number) => void;
    syncHud: () => void;
    flashSaveFeedback: (msg: string) => void;
    applyToolAt: (tile: GridPoint, isContinuousDrag: boolean) => RumblePreset | null;
    selectAtScreenPos: (clientX: number, clientY: number) => boolean;
    pickTileFromEvent: (clientX: number, clientY: number) => GridPoint | null;
    getSlots: () => SaveSlotSummary[];
  } | null>(null);

  // Detect gamepad connect/disconnect and switch cleanly out of gamepad reticle on mouse/touch
  useEffect(() => {
    const syncConnection = (notify: boolean, connectedOverride?: boolean, idOverride?: string) => {
      const gp = gamepadManagerRef.current.getPrimaryGamepad();
      const isConn = connectedOverride ?? Boolean(gp);
      const id = idOverride ?? gp?.id ?? '';
      setGamepadConnected(isConn);
      if (isConn) {
        setGamepadFamily(detectGamepadFamily(id));
        if (notify) {
          flashSaveFeedback('Controle conectado!');
          gamepadManagerRef.current.rumble('click');
        }
      } else {
        if (gamepadActiveRef.current) {
          gamepadActiveRef.current = false;
          setGamepadActive(false);
        }
        if (notify) {
          flashSaveFeedback('Controle desconectado');
        }
      }
    };

    syncConnection(false);

    const onConnect = (e: GamepadEvent) => {
      syncConnection(true, true, e.gamepad.id);
    };
    const onDisconnect = () => {
      syncConnection(true, false, '');
    };
    const onPointerActivity = (e: PointerEvent) => {
      if (!gamepadActiveRef.current) return;
      if (e.pointerType === 'touch') {
        deactivateGamepadMode();
        return;
      }
      const prev = lastMousePosRef.current;
      if (!prev) {
        lastMousePosRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
      if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) > 16) {
        lastMousePosRef.current = { x: e.clientX, y: e.clientY };
        deactivateGamepadMode();
      }
    };

    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('gamepaddisconnected', onDisconnect);
    window.addEventListener('pointermove', onPointerActivity, { passive: true });
    return () => {
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
      window.removeEventListener('pointermove', onPointerActivity);
    };
  }, [deactivateGamepadMode, flashSaveFeedback]);

  // Main 60fps animation & simulation loop (decoupled from React renders)
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudAccum = 0;
    let clockSec = 0;

    const frame = (now: number) => {
      const rawDt = (now - lastTs) / 1000;
      lastTs = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      clockSec += dt;

      const sim = simRef.current!;
      const mode = screenRef.current;

      // Poll Gamepad at 60fps (standard layout: Xbox, PlayStation, Switch Pro, Steam Deck)
      const gp = gamepadManagerRef.current.poll(dt);
      const actions = gamepadActionsRef.current;
      if (gp.connected && gp.anyInput) {
        if (!gamepadActiveRef.current) {
          gamepadActiveRef.current = true;
          setGamepadActive(true);
          setGamepadConnected(true);
          setGamepadFamily(gp.family);
        }
      }

      if (gp.connected && actions) {
        if (mode === 'TITLE_MENU') {
          const slots = actions.getSlots();
          const slotNumbers = slots.map((s) => s.slot);
          if (gp.navUp || gp.navDown) {
            const currIdx = Math.max(0, slotNumbers.indexOf(titleSelectedSlotRef.current));
            const nextIdx =
              (currIdx + (gp.navDown ? 1 : -1) + slotNumbers.length) % slotNumbers.length;
            const nextSlot = slotNumbers[nextIdx];
            titleSelectedSlotRef.current = nextSlot;
            setTitleSelectedSlot(nextSlot);
            sound.playClick();
            gamepadManagerRef.current.rumble('click');
          } else if (gp.justPressed(GP_BTN.A) || gp.justPressed(GP_BTN.START)) {
            const sel = slots.find((s) => s.slot === titleSelectedSlotRef.current) ?? slots[0];
            gamepadManagerRef.current.rumble('build');
            if (sel?.exists) {
              actions.handleContinueSlot(sel.slot);
            } else {
              actions.handleStartNewSlot(sel?.slot ?? 1, 'career');
            }
          } else if (gp.justPressed(GP_BTN.Y)) {
            const sel = slots.find((s) => s.slot === titleSelectedSlotRef.current) ?? slots[0];
            if (sel && !sel.exists) {
              gamepadManagerRef.current.rumble('build');
              actions.handleStartNewSlot(sel.slot, 'sandbox');
            }
          }
        } else if (mode === 'PAUSED') {
          if (gp.justPressed(GP_BTN.B) || gp.justPressed(GP_BTN.START)) {
            sound.playClick();
            gamepadManagerRef.current.rumble('click');
            actions.setScreenMode('PLAYING');
          } else if (gp.navUp || gp.navLeft) {
            if (navigateScopeButtons('[data-gamepad-scope="pause"]', -1)) {
              sound.playClick();
              gamepadManagerRef.current.rumble('click');
            }
          } else if (gp.navDown || gp.navRight) {
            if (navigateScopeButtons('[data-gamepad-scope="pause"]', 1)) {
              sound.playClick();
              gamepadManagerRef.current.rumble('click');
            }
          } else if (gp.justPressed(GP_BTN.A)) {
            gamepadManagerRef.current.rumble('click');
            if (!activateFocusedScopeButton('[data-gamepad-scope="pause"]')) {
              sound.playClick();
              actions.setScreenMode('PLAYING');
            }
          }
          if (Math.abs(gp.ry) > 0) {
            scrollScopeContainer('[data-gamepad-scope="pause"]', gp.ry * 480 * dt);
          }
        } else if (mode === 'PLAYING') {
          if (gp.justPressed(GP_BTN.START)) {
            sound.playClick();
            gamepadManagerRef.current.rumble('click');
            actions.setScreenMode('PAUSED');
          } else {
            // Left Stick smoothly pans camera in gameplay (even with a side panel open)
            if (gp.lx !== 0 || gp.ly !== 0) {
              panCamera3D(
                camera3dRef.current,
                -gp.lx * 460 * dt,
                -gp.ly * 460 * dt,
                0.0014
              );
            }

            if (gp.justPressed(GP_BTN.L3)) {
              actions.centerCamera(false);
              sound.playClick();
              gamepadManagerRef.current.rumble('click');
            }

            // Center reticle aims directly at the tile under the viewport center
            const rect = canvas3dRef.current?.getBoundingClientRect();
            const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
            const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
            if (gamepadActiveRef.current) {
              hoverTileRef.current = actions.pickTileFromEvent(centerX, centerY);
            }

            // Select / View button toggles park entrance inspector
            if (gp.justPressed(GP_BTN.SELECT)) {
              const entrance = sim.getEntrance();
              if (sim.selection?.type === 'building' && sim.selection.id === entrance.id) {
                sim.selection = null;
                sound.playClick();
                actions.syncHud();
              } else {
                actions.handleOpenEntrance();
              }
              gamepadManagerRef.current.rumble('click');
            }

            // LT / RT cycle management drawers
            if (gp.justPressed(GP_BTN.LT) || gp.justPressed(GP_BTN.RT)) {
              const drawerOrder: Exclude<RightDrawerKind, 'none'>[] = [
                'finance',
                'missions',
                'levels',
                'staff',
                'reviews',
              ];
              const curr = rightDrawerRef.current;
              const delta = gp.justPressed(GP_BTN.RT) ? 1 : -1;
              if (curr === 'none') {
                actions.handleToggleDrawer(delta > 0 ? drawerOrder[0] : drawerOrder[drawerOrder.length - 1]);
              } else {
                const idx = drawerOrder.indexOf(curr);
                const next = drawerOrder[(idx + delta + drawerOrder.length) % drawerOrder.length];
                actions.handleToggleDrawer(next);
              }
              gamepadManagerRef.current.rumble('click');
            }

            const panelOpen = Boolean(sim.selection) || rightDrawerRef.current !== 'none';

            if (panelOpen) {
              // Right Stick scrolls the open panel
              if (Math.abs(gp.ry) > 0) {
                scrollScopeContainer('[data-gamepad-scope="panel"]', gp.ry * 520 * dt);
              }

              // D-Pad Up / Down navigates actionable buttons inside the open panel
              if (gp.justRepeated(GP_BTN.UP)) {
                if (navigateScopeButtons('[data-gamepad-scope="panel"]', -1)) {
                  sound.playClick();
                  gamepadManagerRef.current.rumble('click');
                }
              } else if (gp.justRepeated(GP_BTN.DOWN)) {
                if (navigateScopeButtons('[data-gamepad-scope="panel"]', 1)) {
                  sound.playClick();
                  gamepadManagerRef.current.rumble('click');
                }
              }

              // LB / RB adjust price on inspected building/entrance, or rotate terrain otherwise
              if (gp.justRepeated(GP_BTN.LB) || gp.justRepeated(GP_BTN.RB)) {
                const dir = gp.justRepeated(GP_BTN.RB) ? 1 : -1;
                const selB =
                  sim.selection?.type === 'building'
                    ? sim.buildings.find((b) => b.id === sim.selection?.id) ?? null
                    : null;
                const canPrice =
                  selB &&
                  selB.kind !== 'trash_bin' &&
                  (selB.kind === 'entrance' || !isSceneryKind(selB.kind));
                if (selB && canPrice) {
                  const def = selB.kind === 'entrance' ? null : BUILDING_CATALOG[selB.kind];
                  const minP = def ? def.minPrice : ENTRANCE_PRICE_MIN;
                  const maxP = def ? def.maxPrice : ENTRANCE_PRICE_MAX;
                  const step = selB.kind === 'entrance' || selB.kind === 'roller_coaster' ? 2 : 1;
                  const nextPrice = Math.max(minP, Math.min(maxP, selB.price + dir * step));
                  if (nextPrice !== selB.price) {
                    actions.handleChangePrice(selB.id, nextPrice);
                    gamepadManagerRef.current.rumble('click');
                  }
                } else {
                  actions.rotateTerrain(dir);
                  gamepadManagerRef.current.rumble('click');
                }
              }

              // X rotates selected building; Y cycles panel tabs (Finance/Progression/Staff)
              if (gp.justPressed(GP_BTN.X) && sim.selection?.type === 'building') {
                actions.handleRotatePlacementOrSelection();
                gamepadManagerRef.current.rumble('click');
              }
              if (gp.justPressed(GP_BTN.Y)) {
                if (cycleScopeTab('[data-gamepad-scope="panel"]')) {
                  sound.playClick();
                  gamepadManagerRef.current.rumble('click');
                }
              }

              // A clicks focused panel button, or inspects whatever is under the center reticle
              if (gp.justPressed(GP_BTN.A)) {
                if (activateFocusedScopeButton('[data-gamepad-scope="panel"]')) {
                  gamepadManagerRef.current.rumble('click');
                } else if (actions.selectAtScreenPos(centerX, centerY)) {
                  gamepadManagerRef.current.rumble('click');
                }
              }

              // B closes open panel / inspector
              if (gp.justPressed(GP_BTN.B)) {
                sim.selection = null;
                rightDrawerRef.current = 'none';
                setRightDrawer('none');
                sound.playClick();
                gamepadManagerRef.current.rumble('click');
                actions.syncHud();
              }
            } else {
              // Free Park Controls (no side panel open)
              if (Math.abs(gp.ry) > 0) {
                zoomCamera3D(camera3dRef.current, gp.ry * 18 * dt);
              }

              if (gp.justPressed(GP_BTN.LB)) {
                actions.rotateTerrain(-1);
                gamepadManagerRef.current.rumble('click');
              } else if (gp.justPressed(GP_BTN.RB)) {
                actions.rotateTerrain(1);
                gamepadManagerRef.current.rumble('click');
              }

              // D-Pad Left / Right cycles unlocked tools in active category
              if (gp.justRepeated(GP_BTN.LEFT) || gp.justRepeated(GP_BTN.RIGHT)) {
                const lists: Record<ToolbarCategory, BuildableKind[]> = {
                  ride: ALL_RIDE_KINDS,
                  service: ALL_SERVICE_KINDS,
                  scenery: ALL_SCENERY_KINDS,
                };
                const unlockedCat =
                  sim.gameMode === 'sandbox'
                    ? lists[categoryRef.current]
                    : lists[categoryRef.current].filter(
                        (k) => BUILDING_CATALOG[k].unlockLevel <= sim.parkLevel
                      );
                const cycle: ToolId[] = ['select', 'path', ...unlockedCat, 'move', 'demolish'];
                const currIdx = cycle.indexOf(toolRef.current);
                const dir = gp.justRepeated(GP_BTN.RIGHT) ? 1 : -1;
                const nextIdx =
                  currIdx === -1
                    ? dir > 0
                      ? 0
                      : cycle.length - 1
                    : (currIdx + dir + cycle.length) % cycle.length;
                actions.setTool(cycle[nextIdx]);
                gamepadManagerRef.current.rumble('click');
              }

              // D-Pad Up / Down adjusts simulation speed
              if (gp.justPressed(GP_BTN.UP) || gp.justPressed(GP_BTN.DOWN)) {
                const speeds: GameSpeed[] = [0, 1, 2, 4];
                const idx = Math.max(0, speeds.indexOf(sim.speed));
                const nextIdx = Math.max(
                  0,
                  Math.min(speeds.length - 1, idx + (gp.justPressed(GP_BTN.UP) ? 1 : -1))
                );
                if (nextIdx !== idx) {
                  actions.handleSetSpeed(speeds[nextIdx]);
                  gamepadManagerRef.current.rumble('click');
                }
              }

              // Y cycles build category (Atrações -> Serviços -> Paisagem)
              if (gp.justPressed(GP_BTN.Y)) {
                const order: ToolbarCategory[] = ['ride', 'service', 'scenery'];
                const nextCat = order[(order.indexOf(categoryRef.current) + 1) % order.length];
                actions.handleSelectCategory(nextCat);
                gamepadManagerRef.current.rumble('click');
              }

              // X rotates construction or cycles path style when Path tool is active
              if (gp.justPressed(GP_BTN.X)) {
                if (toolRef.current === 'path') {
                  const styles: PathStyle[] = ['stone', 'brick', 'wood', 'bridge'];
                  const nextStyle = styles[(styles.indexOf(pathStyleRef.current) + 1) % styles.length];
                  actions.handleSelectPathStyle(nextStyle);
                } else {
                  actions.handleRotatePlacementOrSelection();
                }
                gamepadManagerRef.current.rumble('click');
              }

              // B cancels move/tool or dismisses level-up banner
              if (gp.justPressed(GP_BTN.B)) {
                if (movingBuildingIdRef.current) {
                  actions.cancelMoving();
                  gamepadManagerRef.current.rumble('click');
                } else if (toolRef.current !== 'select') {
                  actions.setTool('select');
                  gamepadManagerRef.current.rumble('click');
                } else if (sim.recentLevelUp) {
                  actions.handleDismissLevelUp();
                  sound.playClick();
                  gamepadManagerRef.current.rumble('click');
                }
              }

              // A inspects, builds, moves, or holds to continuously paint paths / demolish
              if (gp.justPressed(GP_BTN.A)) {
                pointerRef.current.lastPaintedKey = '';
                if (toolRef.current === 'select') {
                  if (actions.selectAtScreenPos(centerX, centerY)) {
                    gamepadManagerRef.current.rumble('click');
                  }
                } else if (hoverTileRef.current) {
                  const outcome = actions.applyToolAt(hoverTileRef.current, false);
                  if (outcome) gamepadManagerRef.current.rumble(outcome);
                } else {
                  sound.playError();
                  gamepadManagerRef.current.rumble('error');
                }
              } else if (
                gp.isHeld(GP_BTN.A) &&
                (toolRef.current === 'path' || toolRef.current === 'demolish') &&
                hoverTileRef.current
              ) {
                const outcome = actions.applyToolAt(hoverTileRef.current, true);
                if (outcome) gamepadManagerRef.current.rumble(outcome);
              }
            }
          }
        }
      }

      if (mode === 'TITLE_MENU') {
        const cam3d = camera3dRef.current;
        const isLandscape = window.innerWidth > window.innerHeight;
        const isShortLandscape = isLandscape && window.innerHeight <= 540;
        const isPortraitNarrow = !isLandscape && window.innerWidth < 900;
        cam3d.targetX = isPortraitNarrow ? 8.6 : 7.0;
        cam3d.targetZ = 9.6;
        cam3d.pitch = 0.72;
        cam3d.distance = isShortLandscape ? 25 : isPortraitNarrow ? 24 : 21;
        cam3d.yaw = Math.PI * 0.25 + Math.sin(clockSec * 0.16) * 0.42;
        sim.step(dt);
      } else if (mode === 'PLAYING') {
        const keys = heldKeysRef.current;
        let dx = 0;
        let dy = 0;
        if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
        if (dx !== 0 || dy !== 0) {
          if (followingVisitorIdRef.current) {
            followingVisitorIdRef.current = null;
            setFollowingVisitorId(null);
          }
          const len = Math.hypot(dx, dy);
          panCamera3D(
            camera3dRef.current,
            (-dx / len) * 420 * dt,
            (-dy / len) * 420 * dt,
            0.0014
          );
        }

        sim.step(dt);

        if (followingVisitorIdRef.current) {
          const targetVisitor = sim.visitors.find(
            (v) => v.id === followingVisitorIdRef.current
          );
          if (!targetVisitor) {
            followingVisitorIdRef.current = null;
            setFollowingVisitorId(null);
          } else {
            const lerp = Math.min(1, dt * 8);
            camera3dRef.current.targetX +=
              (targetVisitor.x - camera3dRef.current.targetX) * lerp;
            camera3dRef.current.targetZ +=
              (targetVisitor.y - camera3dRef.current.targetZ) * lerp;
          }
        }

        hudAccum += dt;
        if (hudAccum >= (sim.speed === 0 ? 1 : 0.22)) {
          hudAccum = 0;
          setHud(sim.getHudSnapshot());
        }
      }

      // Pausado: mantém o último frame congelado atrás do modal, sem
      // gastar GPU renderizando a cena a cada rAF.
      if (scene3dRef.current && mode !== 'PAUSED') {
        scene3dRef.current.resize(window.innerWidth, window.innerHeight);
        scene3dRef.current.render(sim, {
          camera: camera3dRef.current,
          tool: toolRef.current,
          hoverTile: hoverTileRef.current,
          movingBuildingId: movingBuildingIdRef.current,
          placementRotation: placementRotationRef.current,
          pathStyle: pathStyleRef.current,
          timeSec: clockSec,
          rideCameraBuildingId: ridingBuildingIdRef.current,
        });
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Keyboard controls & window blur cleanup.
  // Regra de ouro: o teclado é do jogador. Tab navega normalmente pelos
  // painéis e nenhum atalho do jogo dispara quando o foco está num elemento
  // interativo (botão/input/select/textarea/contentEditable) ou num modal —
  // Espaço num botão focado ativa o botão, não pausa o jogo.
  useEffect(() => {
    const isInteractiveTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      if (target === document.body) return false;
      if (target.isContentEditable) return true;
      return Boolean(
        target.closest(
          'button, input, select, textarea, a[href], [role="button"], [role="dialog"], [contenteditable="true"]'
        )
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Atalhos do navegador/sistema (Ctrl+R, Cmd+W...) nunca são do jogo.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      deactivateGamepadMode();
      const mode = screenRef.current;
      const interactive = isInteractiveTarget(e.target);
      const modalOpen = mode === 'PAUSED' || Boolean(graphicsError);

      if (mode === 'TITLE_MENU') {
        // Com foco num botão/slot, Enter/Espaço são do elemento focado.
        if (interactive) return;
        if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
          e.preventDefault();
          const slots = listSaveSlots();
          const numbers = slots.map((slot) => slot.slot);
          const currIdx = Math.max(0, numbers.indexOf(titleSelectedSlotRef.current));
          const nextIdx =
            (currIdx + (e.code === 'ArrowDown' ? 1 : -1) + numbers.length) % numbers.length;
          titleSelectedSlotRef.current = numbers[nextIdx];
          setTitleSelectedSlot(numbers[nextIdx]);
          sound.playClick();
          return;
        }
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          // Respeita o slot selecionado (antes entrava no primeiro ocupado).
          const slots = listSaveSlots();
          const selected =
            slots.find((slot) => slot.slot === titleSelectedSlotRef.current) ?? slots[0];
          if (selected?.exists) {
            handleContinueSlot(selected.slot);
          } else {
            handleStartNewSlot(selected?.slot ?? 1, 'career');
          }
        }
        return;
      }

      if (e.code === 'Escape') {
        e.preventDefault();
        if (mode === 'PAUSED') {
          setScreenMode('PLAYING');
          sound.playClick();
        } else if (photoMode) {
          setPhotoMode(false);
          sound.playClick();
        } else if (ridingBuildingIdRef.current) {
          handleToggleRideCamera(ridingBuildingIdRef.current);
        } else if (followingVisitorIdRef.current) {
          handleToggleFollowVisitor(followingVisitorIdRef.current);
        } else if (movingBuildingIdRef.current) {
          cancelMoving();
        } else if (toolRef.current !== 'select') {
          setTool('select');
        } else if (simRef.current?.selection) {
          simRef.current.selection = null;
          syncHud();
        } else if (rightDrawer !== 'none') {
          setRightDrawer('none');
        } else {
          setScreenMode('PAUSED');
          sound.playClick();
        }
        return;
      }

      if (mode !== 'PLAYING' || modalOpen || interactive) return;

      heldKeysRef.current.add(e.code);

      // Tecla segurada não repete ações discretas (pausar, girar, trocar
      // ferramenta); WASD/setas continuam valendo via heldKeys.
      if (e.repeat) return;

      if (e.code === 'Space') {
        e.preventDefault();
        const sim = simRef.current!;
        sim.speed = sim.speed === 0 ? 1 : 0;
        sound.playClick();
        syncHud();
        return;
      }

      // Tab é navegação do navegador — categoria troca no B.
      if (e.code === 'KeyB') {
        const order: ToolbarCategory[] = ['ride', 'service', 'scenery'];
        const nextIdx = (order.indexOf(categoryRef.current) + 1) % order.length;
        handleSelectCategory(order[nextIdx]);
        return;
      }

      const selectCategorySlot = (slotIndex: number) => {
        const lists: Record<ToolbarCategory, BuildableKind[]> = {
          ride: ALL_RIDE_KINDS,
          service: ALL_SERVICE_KINDS,
          scenery: ALL_SCENERY_KINDS,
        };
        const kind = lists[categoryRef.current][slotIndex];
        if (!kind) return;
        const def = BUILDING_CATALOG[kind];
        const sim = simRef.current;
        const isSandbox = sim?.gameMode === 'sandbox';
        const currentLevel = sim?.parkLevel ?? 1;
        if (!isSandbox && def.unlockLevel > currentLevel) {
          handleClickLockedItem(def.unlockLevel);
        } else {
          setTool(kind);
        }
      };

      switch (e.code) {
        case 'KeyQ':
          setTool('select');
          break;
        case 'Digit1':
          setTool('path');
          break;
        case 'Digit2':
          selectCategorySlot(0);
          break;
        case 'Digit3':
          selectCategorySlot(1);
          break;
        case 'Digit4':
          selectCategorySlot(2);
          break;
        case 'Digit5':
          selectCategorySlot(3);
          break;
        case 'Digit6':
          selectCategorySlot(4);
          break;
        case 'Digit7':
          selectCategorySlot(5);
          break;
        case 'Digit8':
          selectCategorySlot(6);
          break;
        case 'Digit9':
          selectCategorySlot(7);
          break;
        case 'KeyM': {
          const sim = simRef.current;
          if (sim?.selection?.type === 'building') {
            const selB = sim.buildings.find((b) => b.id === sim.selection?.id);
            if (selB && selB.kind !== 'entrance') {
              startMovingBuilding(selB.id);
              break;
            }
          }
          setTool('move');
          break;
        }
        case 'KeyX':
          setTool('demolish');
          break;
        case 'KeyR':
          handleRotatePlacementOrSelection();
          break;
        case 'Comma':
          rotateTerrain(-1);
          break;
        case 'Period':
          rotateTerrain(1);
          break;
        case 'KeyC':
          centerCamera(false);
          sound.playClick();
          break;
        case 'KeyF':
          handleToggleDrawer('finance');
          break;
        case 'KeyO':
          handleToggleDrawer('missions');
          break;
        case 'KeyP':
          handleToggleDrawer('levels');
          break;
        case 'KeyE':
          handleToggleDrawer('staff');
          break;
        case 'KeyV':
          handleToggleDrawer('reviews');
          break;
        case 'Equal':
        case 'NumpadAdd':
          adjustZoom(0.15);
          break;
        case 'Minus':
        case 'NumpadSubtract':
          adjustZoom(-0.15);
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeysRef.current.delete(e.code);
    };

    const onBlur = () => {
      heldKeysRef.current.clear();
      activePointersRef.current.clear();
      pinchRef.current = null;
      pointerRef.current.isDown = false;
      pointerRef.current.mode = 'none';
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isInteractiveTarget(e.target)) {
        heldKeysRef.current.clear();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focusin', onFocusIn);
    };
  }, [
    adjustZoom,
    cancelMoving,
    centerCamera,
    deactivateGamepadMode,
    graphicsError,
    handleClickLockedItem,
    handleContinueSlot,
    handleRotatePlacementOrSelection,
    handleSelectCategory,
    handleStartNewSlot,
    handleToggleDrawer,
    handleToggleFollowVisitor,
    handleToggleRideCamera,
    photoMode,
    rightDrawer,
    rotateTerrain,
    setScreenMode,
    setTool,
    startMovingBuilding,
    syncHud,
  ]);

  const pickTileFromEvent = (clientX: number, clientY: number): GridPoint | null => {
    if (!canvas3dRef.current || !scene3dRef.current) return null;
    const rect = canvas3dRef.current.getBoundingClientRect();
    const tile = scene3dRef.current.pickGroundTile(clientX, clientY, rect);
    if (!tile) return null;
    if (!getPlotForTile(tile.x, tile.y, simRef.current?.unlockedPlots)) return null;
    return tile;
  };

  const pickBuildingAtScreenPos = (clientX: number, clientY: number) => {
    const sim = simRef.current;
    if (!sim || !canvas3dRef.current || !scene3dRef.current) return null;
    const rect = canvas3dRef.current.getBoundingClientRect();
    const hit = scene3dRef.current.pickAtScreen(clientX, clientY, rect, sim);
    if (hit?.type === 'building') {
      return sim.buildings.find((b) => b.id === hit.id) ?? null;
    }
    return null;
  };

  const applyToolAt = (tile: GridPoint, isContinuousDrag: boolean): RumblePreset | null => {
    const sim = simRef.current!;
    const tool = toolRef.current;
    const k = `${tile.x},${tile.y}`;
    if (isContinuousDrag && pointerRef.current.lastPaintedKey === k) return null;

    if (tool === 'path') {
      if (sim.placeWithTool('path', tile.x, tile.y, 0, pathStyleRef.current)) {
        pointerRef.current.lastPaintedKey = k;
        scheduleSyncHud();
        return 'click';
      } else if (!isContinuousDrag) {
        sound.playError();
        return 'error';
      }
      return null;
    }

    if (tool === 'demolish') {
      if (sim.demolishAt(tile.x, tile.y)) {
        pointerRef.current.lastPaintedKey = k;
        scheduleSyncHud();
        return 'demolish';
      }
      return isContinuousDrag ? null : 'error';
    }

    if (tool === 'move') {
      if (isContinuousDrag) return null;
      const activeMoveId = movingBuildingIdRef.current;
      if (!activeMoveId) {
        const picked = sim.getBuildingAt(tile.x, tile.y);
        if (picked && picked.kind !== 'entrance') {
          startMovingBuilding(picked.id);
          return 'click';
        } else {
          sound.playError();
          return 'error';
        }
      } else {
        if (sim.moveBuilding(activeMoveId, tile.x, tile.y, placementRotationRef.current)) {
          movingBuildingIdRef.current = null;
          setMovingBuildingId(null);
          toolRef.current = 'select';
          setActiveTool('select');
          syncHud();
          return 'build';
        } else {
          sound.playError();
          return 'error';
        }
      }
    }

    if (tool !== 'select' && !isContinuousDrag) {
      if (sim.placeWithTool(tool, tile.x, tile.y, placementRotationRef.current, pathStyleRef.current)) {
        pointerRef.current.lastPaintedKey = k;
        syncHud();
        return 'build';
      } else {
        sound.playError();
        return 'error';
      }
    }
    return null;
  };

  const selectAtScreenPos = (clientX: number, clientY: number): boolean => {
    const sim = simRef.current!;
    if (canvas3dRef.current && scene3dRef.current) {
      const rect = canvas3dRef.current.getBoundingClientRect();
      const hit = scene3dRef.current.pickAtScreen(clientX, clientY, rect, sim);
      if (hit?.type === 'staff') {
        setRightDrawer('none');
        sim.selection = { type: 'staff', id: hit.id };
        sound.playClick();
        syncHud();
        return true;
      }
      if (hit?.type === 'visitor') {
        setRightDrawer('none');
        sim.selection = { type: 'visitor', id: hit.id };
        sound.playClick();
        syncHud();
        return true;
      }
      if (hit?.type === 'building') {
        setRightDrawer('none');
        sim.selection = { type: 'building', id: hit.id };
        sound.playClick();
        syncHud();
        return true;
      }
      if (hit?.type === 'litter') {
        sim.cleanLitterAt(hit.x, hit.y);
        syncHud();
        return true;
      }
      if (hit?.type === 'ground') {
        if (sim.litter.has(tileKey(hit.tile.x, hit.tile.y))) {
          sim.cleanLitterAt(hit.tile.x, hit.tile.y);
          syncHud();
          return true;
        }
        if (!sim.isTileUnlocked(hit.tile.x, hit.tile.y)) {
          const plot = getPlotForTile(hit.tile.x, hit.tile.y, sim.unlockedPlots);
          if (plot) {
            setRightDrawer('none');
            sim.selection = { type: 'plot', id: plot.id };
            sound.playClick();
            syncHud();
            return true;
          }
        }
      }
      sim.selection = null;
      syncHud();
      return false;
    }
    sim.selection = null;
    syncHud();
    return false;
  };

  gamepadActionsRef.current = {
    setTool,
    handleSelectCategory,
    handleSelectPathStyle,
    handleRotatePlacementOrSelection,
    rotateTerrain,
    centerCamera,
    handleSetSpeed,
    handleOpenEntrance,
    handleToggleDrawer,
    handleContinueSlot,
    handleStartNewSlot,
    setScreenMode,
    cancelMoving,
    handleDismissLevelUp,
    handleChangePrice,
    syncHud,
    flashSaveFeedback,
    applyToolAt,
    selectAtScreenPos,
    pickTileFromEvent,
    getSlots: () => saveSlots,
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    deactivateGamepadMode();
    if (screenRef.current !== 'PLAYING') return;
    e.currentTarget.setPointerCapture(e.pointerId);

    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pointerRef.current;

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const centerX = (pts[0].x + pts[1].x) / 2;
      const centerY = (pts[0].y + pts[1].y) / 2;
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      pinchRef.current = { dist, centerX, centerY, angle };
      p.isDown = true;
      p.dragged = true;
      p.mode = 'none';
      return;
    }

    p.isDown = true;
    p.button = e.button;
    p.startX = e.clientX;
    p.startY = e.clientY;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.dragged = false;
    p.lastPaintedKey = '';

    if (e.button === 1 || e.button === 2) {
      p.mode = 'orbit';
      return;
    }

    if (toolRef.current === 'select') {
      p.mode = 'pan';
    } else if (toolRef.current === 'path' || toolRef.current === 'demolish') {
      p.mode = 'paint';
      if (toolRef.current === 'demolish') {
        const picked = pickBuildingAtScreenPos(e.clientX, e.clientY);
        if (picked && picked.kind !== 'entrance') {
          if (simRef.current?.demolishBuildingById(picked.id)) {
            p.lastPaintedKey = `${picked.x},${picked.y}`;
            syncHud();
            return;
          }
        }
      }
      const tile = pickTileFromEvent(e.clientX, e.clientY);
      if (tile) applyToolAt(tile, false);
    } else if (toolRef.current === 'move') {
      if (!movingBuildingIdRef.current) {
        const picked = pickBuildingAtScreenPos(e.clientX, e.clientY);
        if (picked && picked.kind !== 'entrance') {
          startMovingBuilding(picked.id);
          moveStartedOnDownRef.current = true;
          p.mode = 'move_drag';
          hoverTileRef.current = pickTileFromEvent(e.clientX, e.clientY) ?? {
            x: picked.x,
            y: picked.y,
          };
        } else {
          p.mode = 'none';
          sound.playError();
        }
      } else {
        moveStartedOnDownRef.current = false;
        p.mode = 'move_drag';
        hoverTileRef.current = pickTileFromEvent(e.clientX, e.clientY);
      }
    } else {
      p.mode = 'place';
      hoverTileRef.current = pickTileFromEvent(e.clientX, e.clientY);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (screenRef.current !== 'PLAYING') return;

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const centerX = (pts[0].x + pts[1].x) / 2;
      const centerY = (pts[0].y + pts[1].y) / 2;
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      const dy = centerY - pinchRef.current.centerY;

      let deltaAngle = angle - pinchRef.current.angle;
      if (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      if (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;

      if (pinchRef.current.dist > 4) {
        const scale = pinchRef.current.dist / Math.max(4, dist);
        camera3dRef.current.distance = Math.max(
          6.5,
          Math.min(42, camera3dRef.current.distance * scale)
        );
      }
      orbitCamera3D(camera3dRef.current, deltaAngle, dy * 0.005);
      pinchRef.current = { dist, centerX, centerY, angle };
      hoverTileRef.current = null;
      return;
    }

    hoverTileRef.current = pickTileFromEvent(e.clientX, e.clientY);
    const p = pointerRef.current;
    if (!p.isDown) return;

    const dx = e.clientX - p.lastX;
    const dy = e.clientY - p.lastY;
    const dragThreshold = e.pointerType === 'touch' ? 10 : 6;
    if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > dragThreshold) {
      p.dragged = true;
    }

    if (p.mode === 'orbit') {
      orbitCamera3D(camera3dRef.current, dx * 0.007, dy * 0.006);
    } else if (p.mode === 'pan') {
      panCamera3D(camera3dRef.current, dx, dy);
    } else if (p.mode === 'paint') {
      const tile = hoverTileRef.current;
      if (tile) applyToolAt(tile, true);
    }

    p.lastX = e.clientX;
    p.lastY = e.clientY;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (screenRef.current !== 'PLAYING') return;
    activePointersRef.current.delete(e.pointerId);
    const p = pointerRef.current;

    if (pinchRef.current) {
      if (activePointersRef.current.size < 2) {
        pinchRef.current = null;
        if (activePointersRef.current.size === 1) {
          const remaining = Array.from(activePointersRef.current.values())[0];
          p.lastX = remaining.x;
          p.lastY = remaining.y;
          p.dragged = true;
          p.mode = toolRef.current === 'select' ? 'pan' : 'none';
        } else {
          p.isDown = false;
          p.mode = 'none';
        }
      }
      return;
    }

    if (!p.isDown) return;

    if (p.button === 2 && !p.dragged) {
      if (movingBuildingIdRef.current) {
        cancelMoving();
      } else if (toolRef.current !== 'select') {
        setTool('select');
      }
    } else if (p.button === 0) {
      if (p.mode === 'place') {
        const tile = pickTileFromEvent(e.clientX, e.clientY) ?? hoverTileRef.current;
        if (tile) applyToolAt(tile, false);
        if (e.pointerType === 'touch') hoverTileRef.current = null;
      } else if (p.mode === 'move_drag') {
        if (!moveStartedOnDownRef.current || p.dragged) {
          const tile = pickTileFromEvent(e.clientX, e.clientY) ?? hoverTileRef.current;
          if (tile) applyToolAt(tile, false);
        }
        if (e.pointerType === 'touch') hoverTileRef.current = null;
      } else if (!p.dragged && toolRef.current === 'select') {
        selectAtScreenPos(e.clientX, e.clientY);
      }
    }

    moveStartedOnDownRef.current = false;
    p.isDown = false;
    p.mode = 'none';
  };

  // Gesto cancelado pelo sistema (notificação, troca de app...) NÃO pode
  // construir/mover/selecionar como se fosse um pointerup normal.
  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    moveStartedOnDownRef.current = false;
    pointerRef.current.isDown = false;
    pointerRef.current.mode = 'none';
    pointerRef.current.dragged = false;
    if (e.pointerType === 'touch') hoverTileRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (screenRef.current !== 'PLAYING') return;
    const factor = e.deltaY < 0 ? 0.12 : -0.12;
    adjustZoom(factor);
  };

  const fairEntrancePrice = simRef.current!.getFairEntrancePrice();
  const isSelectedPlotAdjacent = hud.selectedPlot
    ? simRef.current!.isPlotAdjacentToUnlocked(hud.selectedPlot.id)
    : false;

  const canvasCursor =
    screen !== 'PLAYING'
      ? 'default'
      : activeTool === 'move'
        ? movingBuildingId
          ? 'move'
          : 'pointer'
        : activeTool === 'select'
          ? 'grab'
          : activeTool === 'demolish'
            ? 'crosshair'
            : 'cell';

  const hasMechanic = hud.staff.some((s) => s.role === 'mechanic');
  const hasStocker = hud.staff.some((s) => s.role === 'stocker');
  const hasJanitor = hud.staff.some((s) => s.role === 'janitor');

  const movingBuildingObj = movingBuildingId
    ? simRef.current!.buildings.find((b) => b.id === movingBuildingId) ?? null
    : null;

  const contextualBanner = (() => {
    if (screen !== 'PLAYING') return null;
    if (movingBuildingObj) {
      return `Movendo ${getBuildingName(movingBuildingObj.kind)} — R gira · clique no novo local (Esc cancela)`;
    }
    if (activeTool === 'move') {
      return 'Clique em uma atração, serviço ou paisagem para mover de lugar (sem custo)';
    }
    if (hud.brokenCount > 0 && !hasMechanic) {
      return hud.parkLevel >= STAFF_CATALOG.mechanic.unlockLevel
        ? `${hud.brokenCount} atração quebrada! Contrate um Mecânico em Equipe (E) para automatizar consertos.`
        : `${hud.brokenCount} atração quebrada! Clique nela para reparar agora (Mecânico desbloqueia no Nv. 2).`;
    }
    if (hud.outOfStockCount > 0 && !hasStocker) {
      return hud.parkLevel >= STAFF_CATALOG.stocker.unlockLevel
        ? `${hud.outOfStockCount} loja sem estoque! Contrate um Repositor em Equipe (E) para repor automaticamente.`
        : `${hud.outOfStockCount} loja sem estoque! Clique nela para reabastecer (Repositor desbloqueia no Nv. 3).`;
    }
    if (hud.litterCount >= 4 && !hasJanitor) {
      return hud.parkLevel >= STAFF_CATALOG.janitor.unlockLevel
        ? `${hud.litterCount} lixos no chão! Contrate um Zelador em Equipe (E) ou coloque Lixeiras.`
        : `${hud.litterCount} lixos no chão! Clique no lixo para limpar ou coloque Lixeiras na aba Serviços.`;
    }
    if (hud.claimableMissionCount > 0) {
      return 'Missão concluída! Resgate a recompensa em Missões (O).';
    }
    if (hud.rideCount === 0) {
      return hud.disconnectedCount > 0
        ? 'Conecte um caminho (1) até a construção para os visitantes entrarem.'
        : 'Construa um Carrossel (2) ao lado do caminho e clique nos terrenos escuros para expandir.';
    }
    if (hud.disconnectedCount > 0) {
      return `${hud.disconnectedCount} construção sem caminho — visitantes não conseguem chegar. Pinte um caminho (1) até ela.`;
    }
    if (hud.staff.length === 0 && hud.parkLevel >= 2 && hud.rideCount >= 2) {
      return 'Sem funcionários ainda: contrate em Equipe (E) para automatizar consertos, estoque e limpeza.';
    }
    if (hud.money < 150 && hud.gameMode === 'career') {
      return 'Caixa baixo! Confira preços e custos em Finanças (F) antes de construir mais.';
    }
    return null;
  })();

  const hasInspectorOpen = Boolean(
    hud.selectedBuilding || hud.selectedVisitor || hud.selectedStaff || hud.selectedPlot
  );
  const gamepadLabels = useMemo(() => getGamepadLabels(gamepadFamily), [gamepadFamily]);
  const hasAnyPanelOpen = hasInspectorOpen || rightDrawer !== 'none';

  const gamepadHintText = (() => {
    if (!gamepadActive || screen !== 'PLAYING') return null;
    if (hasInspectorOpen) {
      return hud.selectedBuilding
        ? `D-Pad Navegar · ${gamepadLabels.confirm} Confirmar · ${gamepadLabels.lb}/${gamepadLabels.rb} Preço · ${gamepadLabels.rotate} Girar · ${gamepadLabels.cancel} Fechar`
        : `D-Pad Navegar · ${gamepadLabels.confirm} Confirmar · Dir. Rolar · ${gamepadLabels.cancel} Fechar`;
    }
    if (rightDrawer !== 'none') {
      return `D-Pad Navegar · ${gamepadLabels.confirm} Selecionar · ${gamepadLabels.category} Aba · Dir. Rolar · ${gamepadLabels.lt}/${gamepadLabels.rt} Painéis · ${gamepadLabels.cancel} Fechar`;
    }
    if (movingBuildingObj) {
      return `${gamepadLabels.confirm} Colocar · ${gamepadLabels.rotate} Girar · ${gamepadLabels.cancel} Cancelar`;
    }
    if (activeTool === 'path') {
      return `Segure ${gamepadLabels.confirm} Pintar · ${gamepadLabels.rotate} Piso · ${gamepadLabels.category} Categoria · ${gamepadLabels.cancel} Voltar`;
    }
    if (activeTool === 'demolish') {
      return `Segure ${gamepadLabels.confirm} Demolir · D-Pad Ferramentas · ${gamepadLabels.cancel} Voltar`;
    }
    if (activeTool !== 'select') {
      return `${gamepadLabels.confirm} Construir · ${gamepadLabels.rotate} Girar · ${gamepadLabels.category} Categoria · ${gamepadLabels.cancel} Voltar`;
    }
    return `${gamepadLabels.confirm} Inspecionar · D-Pad Itens/Vel. · ${gamepadLabels.category} Categoria · ${gamepadLabels.lb}/${gamepadLabels.rb} Girar · ${gamepadLabels.lt}/${gamepadLabels.rt} Painéis`;
  })();

  const reticleColor =
    activeTool === 'demolish'
      ? '#DC2626'
      : activeTool === 'move'
        ? '#2563EB'
        : activeTool === 'select'
          ? '#F2A922'
          : '#22A06B';

  return (
    <div
      data-gamepad-mode={gamepadActive ? 'true' : 'false'}
      className="relative w-full h-full overflow-hidden bg-[#CBE7F5]"
      onClickCapture={(e) => {
        if (e.detail > 0 && e.target instanceof HTMLElement) {
          e.target.closest<HTMLElement>('button, [role="button"]')?.blur();
        }
      }}
    >
      <canvas
        ref={canvas3dRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => {
          hoverTileRef.current = null;
        }}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className="park-canvas block w-full h-full"
        style={{ cursor: gamepadActive ? 'none' : canvasCursor }}
        tabIndex={0}
        role="application"
        aria-label="Área do parque 3D. WASD ou setas movem a câmera, Espaço pausa o tempo, B troca a categoria de construção, Tab navega pelos painéis."
      />
      <div className="park-vignette" aria-hidden="true" />

      {/* Status discreto: velocidade/pausa, offline/online e atualização.
          aria-live anuncia mudanças sem roubar o foco. */}
      <div className="fixed top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] sm:top-[max(3.875rem,calc(env(safe-area-inset-top)+3.25rem))] landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1 pointer-events-none">
        {screen === 'PLAYING' && hud.speed !== 1 && (
          <div
            role="status"
            className={`rounded-full px-3 py-1 text-[11px] font-bold shadow-sm border ${
              hud.speed === 0
                ? 'bg-[#E54D3C] text-[#FFFDF7] border-[#A62D20]'
                : 'bg-[#FFF3D1] text-[#92400E] border-[#EAB308]'
            }`}
          >
            {hud.speed === 0
              ? '⏸ Tempo pausado — Espaço para retomar'
              : `▶▶ Velocidade ${hud.speed}x`}
          </div>
        )}
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-full px-3 py-1 text-[11px] font-bold bg-[#374151] text-[#FFFDF7] shadow-sm"
          >
            Sem conexão — jogando offline, progresso salvo no aparelho
          </div>
        )}
        {isOnline && showBackOnline && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-full px-3 py-1 text-[11px] font-bold bg-[#15803D] text-[#FFFDF7] shadow-sm"
          >
            Conexão restabelecida
          </div>
        )}
        {updateAvailable && (
          <div
            role="status"
            aria-live="polite"
            className="park-panel rounded-full pl-3 pr-1 py-1 text-[11px] font-bold text-[#2B2A27] inline-flex items-center gap-2 pointer-events-auto"
          >
            <span>Nova versão do jogo disponível</span>
            <button
              type="button"
              onClick={handleApplyUpdate}
              className="park-btn h-6 px-2.5 rounded-full bg-[#E54D3C] hover:bg-[#D13F2F] text-[#FFFDF7] text-[11px] font-bold cursor-pointer"
            >
              Atualizar
            </button>
            <button
              type="button"
              onClick={() => setUpdateAvailable(false)}
              aria-label="Ignorar atualização por agora"
              className="park-btn h-6 w-6 rounded-full hover:bg-[#EFE9DA] text-[#6E695E] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Fallback de WebGL: explicação + recarregar, sem tela branca */}
      {graphicsError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#CBE7F5]/95 p-4">
          <div
            role="alert"
            className="park-panel rounded-2xl w-full max-w-md p-6 flex flex-col items-center text-center gap-3"
          >
            <div className="text-4xl" aria-hidden="true">
              🎢
            </div>
            <h1 className="font-display font-bold text-xl text-[#2B2A27]">
              O parque 3D não conseguiu abrir
            </h1>
            <p className="text-sm text-[#5C574D] leading-relaxed">
              {graphicsError} Seu progresso salvo continua guardado. Recarregue a página para
              tentar de novo; se repetir, atualize o navegador, ative a aceleração de hardware
              nas configurações ou tente outro aparelho.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              autoFocus
              className="park-btn h-11 px-5 rounded-xl bg-[#E54D3C] hover:bg-[#D13F2F] text-[#FFFDF7] font-display font-semibold text-sm shadow-[0_3px_0_#A62D20] cursor-pointer"
            >
              Recarregar a página
            </button>
          </div>
        </div>
      )}

      {/* Console-style Center Reticle (visible only while actively using a Gamepad) */}
      {gamepadActive && screen === 'PLAYING' && (
        <div
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-15 pointer-events-none"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 44 44"
            className="w-9 h-9 drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
          >
            <circle
              cx="22"
              cy="22"
              r="11"
              fill="none"
              stroke="#FFFDF7"
              strokeWidth="3.2"
              opacity="0.92"
            />
            <circle
              cx="22"
              cy="22"
              r="11"
              fill="none"
              stroke={reticleColor}
              strokeWidth="1.8"
            />
            <line x1="22" y1="4" x2="22" y2="10" stroke="#FFFDF7" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="22" y1="34" x2="22" y2="40" stroke="#FFFDF7" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="4" y1="22" x2="10" y2="22" stroke="#FFFDF7" strokeWidth="2.4" strokeLinecap="round" />
            <line x1="34" y1="22" x2="40" y2="22" stroke="#FFFDF7" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="22" cy="22" r="2.3" fill={reticleColor} stroke="#FFFDF7" strokeWidth="1" />
          </svg>
        </div>
      )}

      {screen === 'TITLE_MENU' && (
        <TitleScreen
          slots={saveSlots}
          selectedSlot={titleSelectedSlot}
          onSelectSlot={setTitleSelectedSlot}
          gamepadConnected={gamepadConnected}
          gamepadLabels={gamepadLabels}
          cloudEnabled={isSupabaseConfigured}
          cloudUser={cloudUser}
          cloudSyncing={cloudSyncing}
          cloudError={cloudError}
          onSignInGoogle={handleSignInGoogleClick}
          onSignOutCloud={handleSignOutCloudClick}
          onContinueSlot={handleContinueSlot}
          onNewSlot={handleStartNewSlot}
          onDeleteSlot={handleDeleteSlot}
        />
      )}

      {screen !== 'TITLE_MENU' && photoMode && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
          <button
            type="button"
            onClick={() => {
              setPhotoMode(false);
              sound.playClick();
            }}
            className="park-panel park-btn rounded-full px-4 py-2 text-xs font-bold text-[#2B2A27] inline-flex items-center gap-2 cursor-pointer border border-[#D7CEBC]"
          >
            <Camera className="w-4 h-4 text-[#E54D3C]" />
            Sair do Modo Foto (Esc)
          </button>
        </div>
      )}

      {screen !== 'TITLE_MENU' && !photoMode && (
        <>
          <TopHud
            hud={hud}
            muted={muted}
            levelsOpen={rightDrawer === 'levels'}
            financeOpen={rightDrawer === 'finance'}
            missionsOpen={rightDrawer === 'missions'}
            reviewsOpen={rightDrawer === 'reviews'}
            staffOpen={rightDrawer === 'staff'}
            saveFeedback={saveFeedback}
            cloudEnabled={isSupabaseConfigured}
            cloudUser={cloudUser}
            onSetSpeed={handleSetSpeed}
            onOpenEntrance={handleOpenEntrance}
            onToggleFinance={handleToggleFinance}
            onToggleMissions={handleToggleMissions}
            onToggleLevels={handleToggleLevels}
            onToggleStaff={handleToggleStaff}
            onToggleReviews={handleToggleReviews}
            onSave={handleManualSave}
            onToggleMute={handleToggleMute}
            onOpenMenu={handleOpenMenu}
          />

          {/* Compact Special Event Notice (top-left, collapsible) */}
          {hud.activeEvent && screen === 'PLAYING' && !hud.recentLevelUp && (
            <div
              className={`fixed top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] sm:top-[max(3.875rem,calc(env(safe-area-inset-top)+3.25rem))] landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] left-[max(0.5rem,env(safe-area-inset-left))] sm:left-[max(0.625rem,env(safe-area-inset-left))] landscape-short:left-[max(3.1rem,calc(env(safe-area-inset-left)+2.75rem))] z-10 max-w-[calc(100vw-1rem)] sm:max-w-[300px] landscape-short:max-w-[240px] pointer-events-auto ${
                hasInspectorOpen || rightDrawer !== 'none' ? 'hidden sm:block landscape-short:block' : ''
              }`}
            >
              <button
                type="button"
                aria-expanded={eventExpanded}
                aria-label={`Evento do dia: ${hud.activeEvent.title}. Toque para ${eventExpanded ? 'recolher' : 'ver'} detalhes`}
                onClick={() => setEventExpanded((prev) => !prev)}
                className="park-panel park-btn rounded-xl landscape-short:rounded-lg px-2.5 py-1.5 flex items-start gap-2 border-l-4 border-l-[#F59E0B] text-left cursor-pointer"
                title="Toque para ver detalhes do evento"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs landscape-short:text-[11px] font-bold text-[#2B2A27] leading-tight flex items-center gap-1.5">
                    <span>{hud.activeEvent.title}</span>
                    {typeof hud.activeEvent.target === 'number' && (
                      <span
                        className={`font-mono-num text-[10px] px-1.5 py-0.5 rounded ${
                          hud.activeEvent.completed
                            ? 'bg-[#DCFCE7] text-[#15803D]'
                            : 'bg-[#FEF3C7] text-[#B45309]'
                        }`}
                      >
                        {Math.min(hud.activeEvent.current ?? 0, hud.activeEvent.target)}/
                        {hud.activeEvent.target}
                      </span>
                    )}
                  </div>
                  {eventExpanded && (
                    <div className="text-[11px] landscape-short:text-[10px] text-[#5C574D] mt-0.5 leading-snug">
                      {hud.activeEvent.description}
                    </div>
                  )}
                </div>
              </button>
            </div>
          )}

          {/* Non-blocking Level-Up Celebration Banner */}
          {hud.recentLevelUp && screen === 'PLAYING' && (
            <div role="status" aria-live="polite" className="fixed top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] sm:top-[max(3.875rem,calc(env(safe-area-inset-top)+3.25rem))] landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] left-1/2 -translate-x-1/2 z-30 w-[92vw] max-w-[440px] landscape-short:max-w-[380px] pointer-events-auto">
              <div className="park-panel rounded-2xl landscape-short:rounded-xl border-2 border-[#EAB308] bg-[#FFFBEB] px-4 py-3 landscape-short:px-3 landscape-short:py-2 flex items-start gap-3 landscape-short:gap-2">
                <div className="w-9 h-9 rounded-xl bg-[#F59E0B] text-[#FFFDF7] inline-flex items-center justify-center shrink-0 mt-0.5">
                  <Award className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display font-bold text-sm text-[#2B2A27] truncate">
                      Nível {hud.recentLevelUp.level}: {hud.recentLevelUp.title}!
                    </div>
                    {hud.recentLevelUp.rewardMoney > 0 && (
                      <span className="font-mono-num text-xs font-bold text-[#15803D] shrink-0">
                        +R$ {hud.recentLevelUp.rewardMoney.toLocaleString('pt-BR')}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#5C574D] mt-0.5 leading-snug">
                    Desbloqueado: {hud.recentLevelUp.unlocks.join(' · ')}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        handleDismissLevelUp();
                        if (simRef.current) simRef.current.selection = null;
                        setRightDrawer('levels');
                        sound.playClick();
                      }}
                      className="park-btn h-7 px-2.5 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF7] text-[11px] font-bold cursor-pointer"
                    >
                      Ver novidades
                    </button>
                    <button
                      type="button"
                      onClick={handleDismissLevelUp}
                      className="park-btn h-7 px-2 rounded-lg hover:bg-[#F3E8C8] text-[#6E695E] text-[11px] font-semibold cursor-pointer"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDismissLevelUp}
                  aria-label="Fechar aviso de nível"
                  className="park-btn h-7 w-7 rounded-lg hover:bg-[#F3E8C8] text-[#6E695E] inline-flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          <InspectorPanel
            hud={hud}
            fairEntrancePrice={fairEntrancePrice}
            isSelectedPlotAdjacent={isSelectedPlotAdjacent}
            onClose={handleCloseInspector}
            onChangePrice={handleChangePrice}
            onRepairBuilding={handleRepairBuilding}
            onRestockBuilding={handleRestockBuilding}
            onUpgradeBuilding={handleUpgradeBuilding}
            onRotateBuilding={handleRotateBuildingById}
            onStartMoveBuilding={startMovingBuilding}
            onDemolishBuilding={handleDemolishSelected}
            onFireStaff={handleFireStaff}
            onBuyPlot={handleBuyPlot}
            followingVisitorId={followingVisitorId}
            onToggleFollowVisitor={handleToggleFollowVisitor}
            ridingBuildingId={ridingBuildingId}
            onToggleRideCamera={handleToggleRideCamera}
          />

          {ridingBuildingId && screen === 'PLAYING' && (
            <div className="fixed top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
              <div className="park-panel rounded-xl px-3 py-1.5 flex items-center gap-2.5 border-2 border-[#0EA5E9] bg-[#F0F9FF]">
                <span className="text-xs font-bold text-[#0C4A6E]">
                  No brinquedo:{' '}
                  {(() => {
                    const b = simRef.current!.buildings.find((item) => item.id === ridingBuildingId);
                    return b ? getBuildingName(b.kind) : 'Atração';
                  })()}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleRideCamera(ridingBuildingId)}
                  className="park-btn h-7 px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-bold cursor-pointer"
                >
                  Sair (Esc)
                </button>
              </div>
            </div>
          )}

          {followingVisitorId && screen === 'PLAYING' && (
            <div className="fixed top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
              <div className="park-panel rounded-xl px-3 py-1.5 flex items-center gap-2.5 border-2 border-[#2563EB] bg-[#EFF6FF]">
                <span className="text-xs font-bold text-[#1E3A8A]">
                  Passeando com{' '}
                  {simRef.current!.visitors.find((v) => v.id === followingVisitorId)?.name ?? 'Visitante'}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleFollowVisitor(followingVisitorId)}
                  className="park-btn h-7 px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-bold cursor-pointer"
                >
                  Sair (Esc)
                </button>
              </div>
            </div>
          )}

          {rightDrawer === 'finance' && !hasInspectorOpen && (
            <FinancePanel
              hud={hud}
              fairEntrancePrice={fairEntrancePrice}
              onChangeEntrancePrice={handleChangeEntrancePrice}
              onChangeGroupPrice={handleChangeGroupPrice}
              onApplyFairPricesAll={handleApplyFairPricesAll}
              onClose={handleCloseDrawer}
            />
          )}

          {rightDrawer === 'missions' && !hasInspectorOpen && (
            <MissionsPanel
              hud={hud}
              onClaimMission={handleClaimMission}
              onClose={handleCloseDrawer}
            />
          )}

          {rightDrawer === 'levels' && !hasInspectorOpen && (
            <ProgressionPanel
              hud={hud}
              onBuyResearch={handleBuyResearch}
              onActivatePrestige={handleActivatePrestige}
              onClose={handleCloseDrawer}
            />
          )}

          {rightDrawer === 'reviews' && !hasInspectorOpen && (
            <ReviewsPanel
              reviews={hud.reviews}
              averageRating={hud.averageReviewRating}
              onClose={handleCloseDrawer}
            />
          )}

          {rightDrawer === 'staff' && !hasInspectorOpen && (
            <StaffAndUpgradesPanel
              hud={hud}
              onClose={handleCloseDrawer}
              onHireStaff={handleHireStaff}
              onFireStaff={handleFireStaff}
              onUpgradeService={handleUpgradeService}
            />
          )}

          {/* Compact Camera Zoom, Terrain Rotation & Center Controls */}
          <div
            className={`fixed left-[max(0.5rem,env(safe-area-inset-left))] sm:left-[max(0.625rem,env(safe-area-inset-left))] bottom-[max(8.25rem,calc(env(safe-area-inset-bottom)+7.75rem))] sm:bottom-[120px] landscape-short:top-[44%] landscape-short:-translate-y-1/2 landscape-short:bottom-auto z-20 flex flex-col gap-1 pointer-events-auto ${
              hasInspectorOpen || rightDrawer !== 'none' ? 'hidden sm:flex landscape-short:flex' : ''
            }`}
          >
            <div className="park-panel rounded-xl landscape-short:rounded-lg p-1 landscape-short:p-0.5 flex flex-col gap-1 landscape-short:gap-0.5">
              <button
                type="button"
                onClick={() => rotateTerrain(-1)}
                title="Girar terreno para esquerda (,)"
                aria-label="Girar terreno para esquerda"
                className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => rotateTerrain(1)}
                title="Girar terreno para direita (.)"
                aria-label="Girar terreno para direita"
                className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
              >
                <RotateCw className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              </button>
              <div className="h-px bg-[#E3DBC9] mx-1 landscape-short:mx-0.5" aria-hidden="true" />
              <button
                type="button"
                onClick={() => adjustZoom(0.18)}
                title="Aproximar (+)"
                aria-label="Aproximar"
                className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => adjustZoom(-0.18)}
                title="Afastar (-)"
                aria-label="Afastar"
                className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  centerCamera(false);
                  sound.playClick();
                }}
                title="Centralizar câmera (C)"
                aria-label="Centralizar câmera"
                className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
              >
                <Crosshair className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhotoMode(true);
                  sound.playClick();
                }}
                title="Modo Foto (oculta interface)"
                aria-label="Modo Foto"
                className="park-btn h-9 w-9 landscape-short:h-7 landscape-short:w-7 rounded-lg landscape-short:rounded-md hover:bg-[#F2ECDE] text-[#2B2A27] inline-flex items-center justify-center cursor-pointer"
              >
                <Camera className="w-4 h-4 landscape-short:w-3.5 landscape-short:h-3.5" />
              </button>
            </div>
          </div>

          {screen === 'PLAYING' &&
            hud.gameMode === 'career' &&
            hud.day <= 2 &&
            !tutorialDismissed &&
            !hasInspectorOpen &&
            rightDrawer === 'none' && (() => {
              const rides = simRef.current!.buildings.filter((b) => isRideKind(b.kind));
              const step1 = rides.length > 0;
              const step2 = step1 && rides.every((b) => b.connected);
              const step3 = rides.some(
                (b) =>
                  b.kind !== 'entrance' &&
                  (b.level > 1 || b.price !== BUILDING_CATALOG[b.kind].defaultPrice)
              );
              if (step1 && step2 && step3) return null;
              const steps = [
                { done: step1, label: 'Construa uma atração na barra abaixo' },
                { done: step2, label: 'Conecte um caminho até a atração' },
                { done: step3, label: 'Clique na atração e ajuste o preço ou nível' },
              ];
              return (
                <div className="fixed top-[max(3.75rem,calc(env(safe-area-inset-top)+3.25rem))] right-[max(0.5rem,env(safe-area-inset-right))] z-20 w-[235px] pointer-events-auto hidden sm:block">
                  <div className="park-panel rounded-xl p-2.5 border border-[#D7CEBC]">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[11px] font-bold text-[#2B2A27]">
                        Primeiros Passos
                      </span>
                      <button
                        type="button"
                        aria-label="Pular dicas de primeiros passos"
                        onClick={() => setTutorialDismissed(true)}
                        className="text-[10px] font-semibold text-[#6E695E] hover:text-[#2B2A27] cursor-pointer"
                      >
                        Pular
                      </button>
                    </div>
                    <div className="flex flex-col gap-1">
                      {steps.map((st, idx) => (
                        <div
                          key={idx}
                          className={`flex items-start gap-1.5 text-[11px] leading-tight ${
                            st.done ? 'text-[#15803D] line-through opacity-75' : 'text-[#4A4740]'
                          }`}
                        >
                          {st.done ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#16A34A]" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#9CA3AF]" />
                          )}
                          <span>{st.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

          {movingBuildingObj && screen === 'PLAYING' && !hasInspectorOpen && rightDrawer === 'none' && (
            <div className="sm:hidden landscape-short:block fixed bottom-[max(8.25rem,calc(env(safe-area-inset-bottom)+7.75rem))] landscape-short:bottom-[max(5.8rem,calc(env(safe-area-inset-bottom)+5.4rem))] left-1/2 -translate-x-1/2 z-20 pointer-events-auto max-w-[calc(100vw-5.5rem)]">
              <div className="park-panel rounded-xl px-3 py-1.5 flex items-center gap-2">
                <span className="text-xs font-semibold text-[#2B2A27] truncate">
                  Movendo {getBuildingName(movingBuildingObj.kind)}
                </span>
                <button
                  type="button"
                  onClick={cancelMoving}
                  className="park-btn h-7 px-2 rounded-lg bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-bold shrink-0 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {gamepadHintText ? (
            <div
              className={`fixed left-1/2 -translate-x-1/2 z-20 pointer-events-none ${
                hasAnyPanelOpen
                  ? 'bottom-[max(0.5rem,env(safe-area-inset-bottom))] sm:bottom-[120px] landscape-short:bottom-[max(0.4rem,env(safe-area-inset-bottom))]'
                  : 'bottom-[max(7.6rem,calc(env(safe-area-inset-bottom)+7.1rem))] sm:bottom-[120px] landscape-short:bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+5.1rem))]'
              }`}
            >
              <div className="park-panel rounded-xl px-3 py-1 text-[11px] font-semibold text-[#3D3A34] inline-flex items-center gap-1.5 whitespace-nowrap max-w-[92vw] overflow-hidden">
                <Gamepad2 className="w-3.5 h-3.5 text-[#E54D3C] shrink-0" />
                <span className="truncate">{gamepadHintText}</span>
              </div>
            </div>
          ) : (
            contextualBanner && (
              <div role="status" aria-live="polite" className="fixed bottom-[120px] left-1/2 -translate-x-1/2 z-10 pointer-events-none hidden sm:block landscape-short:hidden">
                <div className="park-panel rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[#4A4740] whitespace-nowrap">
                  {contextualBanner}
                </div>
              </div>
            )
          )}

          <BuildToolbar
            activeTool={activeTool}
            activeCategory={activeCategory}
            money={hud.money}
            parkLevel={hud.parkLevel}
            isSandbox={hud.gameMode === 'sandbox'}
            isMoving={Boolean(movingBuildingId)}
            pathStyle={pathStyle}
            placementRotation={placementRotation}
            hiddenOnMobile={hasInspectorOpen || rightDrawer !== 'none'}
            gamepadActive={gamepadActive}
            onSelectCategory={handleSelectCategory}
            onSelectTool={setTool}
            onSelectPathStyle={handleSelectPathStyle}
            onRotatePlacement={handleRotatePlacementOrSelection}
            onClickLockedItem={handleClickLockedItem}
          />
        </>
      )}

      {screen === 'PAUSED' && (
        <PauseModal
          activeSlot={hud.activeSlot}
          gameMode={hud.gameMode}
          muted={muted}
          gamepadConnected={gamepadConnected}
          gamepadLabels={gamepadLabels}
          cloudEnabled={isSupabaseConfigured}
          cloudUser={cloudUser}
          cloudSyncing={cloudSyncing}
          onSignInGoogle={handleSignInGoogleClick}
          onSignOutCloud={handleSignOutCloudClick}
          onResume={handleResume}
          onSave={handleManualSave}
          onToggleMute={handleToggleMute}
          onNewPark={handleNewParkActiveSlot}
          onBackToTitle={handleBackToTitle}
        />
      )}
    </div>
  );
}
