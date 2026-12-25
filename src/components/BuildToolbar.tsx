import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Hammer, Lock, MousePointer2, Move, RotateCw, Trash2 } from 'lucide-react';
import {
  ALL_RIDE_KINDS,
  ALL_SCENERY_KINDS,
  ALL_SERVICE_KINDS,
  BUILDING_CATALOG,
  PATH_COST,
  PATH_STYLES_CATALOG,
} from '../game/catalog';
import { getToolThumbnail3D } from '../game/renderer3d';
import {
  BuildableKind,
  BuildingRotation,
  PathStyle,
  ToolbarCategory,
  ToolId,
} from '../game/types';

interface BuildToolbarProps {
  activeTool: ToolId;
  activeCategory: ToolbarCategory;
  money: number;
  parkLevel: number;
  isSandbox: boolean;
  isMoving: boolean;
  pathStyle: PathStyle;
  placementRotation: BuildingRotation;
  hiddenOnMobile?: boolean;
  gamepadActive?: boolean;
  onSelectCategory: (cat: ToolbarCategory) => void;
  onSelectTool: (tool: ToolId) => void;
  onSelectPathStyle: (style: PathStyle) => void;
  onRotatePlacement: () => void;
  onClickLockedItem: (unlockLevel: number) => void;
}

const ToolGlyph: React.FC<{ kind: ToolId }> = React.memo(({ kind }) => {
  const thumb = useMemo(() => {
    if (kind === 'select' || kind === 'move' || kind === 'demolish') return null;
    return getToolThumbnail3D(kind);
  }, [kind]);

  if (kind === 'select') return <MousePointer2 className="w-5 h-5 text-[#2B2A27]" />;
  if (kind === 'move') return <Move className="w-5 h-5 text-[#2563EB]" />;
  if (kind === 'demolish') return <Trash2 className="w-5 h-5 text-[#DC2626]" />;
  if (thumb) {
    return (
      <img
        src={thumb}
        alt=""
        draggable={false}
        className="w-7 h-7 object-contain drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)] pointer-events-none"
      />
    );
  }

  switch (kind) {
    case 'path':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,4 21,9.5 12,15 3,9.5" fill="#E6DEC8" stroke="#9C8E72" strokeWidth="1.5" />
          <polygon points="3,9.5 12,15 12,18.5 3,13" fill="#C4B596" />
          <polygon points="21,9.5 12,15 12,18.5 21,13" fill="#B09F7E" />
        </svg>
      );
    case 'carousel':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,3 21,10 3,10" fill="#E54D3C" />
          <polygon points="12,3 15.5,10 8.5,10" fill="#FFFDF7" />
          <rect x="6" y="10" width="12" height="7" fill="#F6E5C5" />
          <line x1="8" y1="10" x2="8" y2="17" stroke="#D99B1E" strokeWidth="1.5" />
          <line x1="12" y1="10" x2="12" y2="17" stroke="#D99B1E" strokeWidth="1.5" />
          <line x1="16" y1="10" x2="16" y2="17" stroke="#D99B1E" strokeWidth="1.5" />
          <rect x="4" y="17" width="16" height="3" rx="1" fill="#C69F66" />
        </svg>
      );
    case 'teacups':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <ellipse cx="12" cy="18.5" rx="8.5" ry="2.5" fill="#F3E8FF" stroke="#A855F7" strokeWidth="1.2" />
          <path d="M6.5 10.5 H15.5 L14.2 16.2 C13.8 17.5 8.2 17.5 7.8 16.2 Z" fill="#EC4899" />
          <path d="M15.5 11.5 C18 11.5 18 15 15.2 15" fill="none" stroke="#DB2777" strokeWidth="1.7" strokeLinecap="round" />
          <ellipse cx="11" cy="10.5" rx="4.5" ry="1.4" fill="#FBCFE8" />
          <circle cx="11" cy="7" r="1.4" fill="#F59E0B" />
        </svg>
      );
    case 'ferris_wheel':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <circle cx="12" cy="10.5" r="7" fill="none" stroke="#2E86DE" strokeWidth="2" />
          <line x1="12" y1="3.5" x2="12" y2="17.5" stroke="#94A3B8" strokeWidth="1.2" />
          <line x1="5" y1="10.5" x2="19" y2="10.5" stroke="#94A3B8" strokeWidth="1.2" />
          <path d="M7.5 20.5 L12 10.5 L16.5 20.5" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="10.5" r="2.2" fill="#F2A922" />
          <circle cx="12" cy="3.5" r="1.8" fill="#E54D3C" />
          <circle cx="19" cy="10.5" r="1.8" fill="#22A06B" />
          <circle cx="5" cy="10.5" r="1.8" fill="#F2A922" />
        </svg>
      );
    case 'bumper_cars':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <line x1="16" y1="4" x2="16" y2="12" stroke="#64748B" strokeWidth="1.4" />
          <circle cx="16" cy="4" r="1.3" fill="#FACC15" />
          <path d="M5.5 13 C5.5 9.5 15.5 9.5 17 13 Z" fill="#9333EA" />
          <rect x="4" y="13" width="16" height="4" rx="2" fill="#334155" />
          <rect x="6" y="14.2" width="12" height="1.5" rx="0.7" fill="#FACC15" />
          <circle cx="8.5" cy="10.5" r="1.4" fill="#FDE68A" />
        </svg>
      );
    case 'viking_ship':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M7 20 L12 5 L17 20" fill="none" stroke="#7A4F2B" strokeWidth="2" strokeLinecap="round" />
          <line x1="12" y1="5" x2="9" y2="14" stroke="#475569" strokeWidth="1.4" />
          <line x1="12" y1="5" x2="15" y2="14" stroke="#475569" strokeWidth="1.4" />
          <path d="M3.5 12 Q8 19 12 19 Q16 19 20.5 12 L18 15 Q12 16.5 6 15 Z" fill="#8B4513" />
          <circle cx="3.5" cy="11.5" r="1.4" fill="#F2A922" />
          <circle cx="20.5" cy="11.5" r="1.4" fill="#F2A922" />
          <circle cx="12" cy="5" r="1.8" fill="#F2A922" />
        </svg>
      );
    case 'drop_tower':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="10.2" y="3.5" width="3.6" height="16.5" rx="1" fill="#64748B" />
          <circle cx="12" cy="3.5" r="2" fill="#F59E0B" />
          <rect x="6.5" y="9" width="11" height="3.2" rx="1.4" fill="#0EA5E9" />
          <path d="M6 20 H18" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
          <path d="M5 13 L5 17 M19 13 L19 17" stroke="#0EA5E9" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'roller_coaster':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M3 18 C6 5, 10 5, 13 13 C15 18, 18 8, 21 15" fill="none" stroke="#F29F05" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="7.5" y1="9" x2="7.5" y2="20" stroke="#8C6239" strokeWidth="1.6" />
          <line x1="13" y1="14" x2="13" y2="20" stroke="#8C6239" strokeWidth="1.6" />
          <line x1="18.5" y1="12" x2="18.5" y2="20" stroke="#8C6239" strokeWidth="1.6" />
          <circle cx="8" cy="7.5" r="2.3" fill="#E54D3C" />
        </svg>
      );
    case 'mini_train':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4" y="10" width="13" height="6" rx="1.5" fill="#DC2626" />
          <rect x="13" y="7" width="4" height="4" rx="0.8" fill="#F59E0B" />
          <rect x="6" y="6.5" width="2.5" height="3.5" fill="#334155" />
          <circle cx="7" cy="4.5" r="1.4" fill="#94A3B8" />
          <circle cx="7.5" cy="17.5" r="2" fill="#1E293B" />
          <circle cx="13.5" cy="17.5" r="2" fill="#1E293B" />
        </svg>
      );
    case 'wave_swinger':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="10.5" y="9" width="3" height="11" fill="#EA580C" />
          <polygon points="12,3.5 21,9 3,9" fill="#F97316" />
          <line x1="6" y1="9" x2="4.5" y2="15" stroke="#64748B" strokeWidth="1.3" />
          <line x1="18" y1="9" x2="19.5" y2="15" stroke="#64748B" strokeWidth="1.3" />
          <circle cx="4.5" cy="15.5" r="1.8" fill="#3B82F6" />
          <circle cx="19.5" cy="15.5" r="1.8" fill="#10B981" />
        </svg>
      );
    case 'haunted_house':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,3 20,10 4,10" fill="#312E81" />
          <rect x="5.5" y="10" width="13" height="9.5" rx="1" fill="#5B21B6" />
          <rect x="8" y="12" width="2.6" height="3" fill="#A3E635" />
          <rect x="13.4" y="12" width="2.6" height="3" fill="#A3E635" />
          <path d="M10.5 19.5 V16.5 C10.5 15.5 13.5 15.5 13.5 16.5 V19.5 Z" fill="#1E1B4B" />
        </svg>
      );
    case 'cinema_4d':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M4.5 13 C4.5 7, 19.5 7, 19.5 13 Z" fill="#0284C7" />
          <rect x="4" y="13" width="16" height="6.5" rx="1.5" fill="#0F172A" />
          <ellipse cx="12" cy="13" rx="8" ry="1.8" fill="#38BDF8" />
          <text x="12" y="17.5" textAnchor="middle" fill="#FFFDF7" fontSize="5.5" fontWeight="700">4D</text>
        </svg>
      );
    case 'water_splash':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M4 7 L14 16" stroke="#38BDF8" strokeWidth="3.5" strokeLinecap="round" />
          <ellipse cx="11" cy="13" rx="3.5" ry="2" fill="#F59E0B" />
          <path d="M3 18 Q7.5 15.5 12 18 Q16.5 20.5 21 18" fill="none" stroke="#0284C7" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="17" cy="13" r="1.5" fill="#7DD3FC" />
          <circle cx="19.5" cy="15" r="1.2" fill="#BAE6FD" />
        </svg>
      );
    case 'rainbow_slide':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4" y="6" width="5" height="14" rx="1" fill="#EC4899" />
          <path d="M9 7 L20 18" stroke="#EF4444" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M9 10 L18 19" stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M9 13 L16 20" stroke="#3B82F6" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'mirror_maze':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,3.5 21,11 3,11" fill="#E11D48" />
          <polygon points="12,3.5 15.5,11 8.5,11" fill="#FFFDF7" />
          <rect x="5" y="11" width="14" height="8.5" rx="1" fill="#FDA4AF" />
          <circle cx="12" cy="3.5" r="1.3" fill="#FACC15" />
        </svg>
      );
    case 'samba_disc':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <ellipse cx="12" cy="14" rx="8.5" ry="4" fill="#9333EA" stroke="#FACC15" strokeWidth="1.5" />
          <ellipse cx="12" cy="12.5" rx="3.2" ry="1.4" fill="#FFFDF7" />
          <circle cx="7" cy="13" r="1.3" fill="#38BDF8" />
          <circle cx="17" cy="13" r="1.3" fill="#F472B6" />
        </svg>
      );
    case 'panoramic_tower':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="10.8" y="4" width="2.4" height="16" fill="#0D9488" />
          <ellipse cx="12" cy="11" rx="6.5" ry="2.6" fill="#14B8A6" stroke="#99F6E4" strokeWidth="1.2" />
          <circle cx="12" cy="4" r="1.8" fill="#FACC15" />
        </svg>
      );
    case 'kamikaze':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M6 20 L12 8 L18 20" fill="none" stroke="#475569" strokeWidth="2" strokeLinecap="round" />
          <line x1="6" y1="6" x2="18" y2="14" stroke="#E11D48" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="18" y1="6" x2="6" y2="14" stroke="#2563EB" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="12" cy="9" r="1.8" fill="#FACC15" />
        </svg>
      );
    case 'space_simulator':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <ellipse cx="12" cy="13" rx="8" ry="4.5" fill="#CBD5E1" stroke="#4F46E5" strokeWidth="1.5" />
          <ellipse cx="14" cy="12" rx="3.5" ry="1.8" fill="#38BDF8" />
          <circle cx="5.5" cy="14" r="1.8" fill="#6366F1" />
        </svg>
      );
    case 'mega_looping':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M3 18 H21" stroke="#E11D48" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="11" r="6" fill="none" stroke="#F43F5E" strokeWidth="2.6" />
          <circle cx="12" cy="11" r="6" fill="none" stroke="#FACC15" strokeWidth="1" strokeDasharray="3 3" />
          <circle cx="12" cy="5" r="2" fill="#FACC15" />
        </svg>
      );
    case 'food_stall':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M5 11 C5 7, 19 7, 19 11 Z" fill="#F59E0B" />
          <rect x="4.5" y="11" width="15" height="2" rx="1" fill="#22C55E" />
          <rect x="5" y="13" width="14" height="2.6" rx="1" fill="#6B3A1E" />
          <path d="M5 16 H19 V17.5 C19 19, 5 19, 5 17.5 Z" fill="#D97706" />
        </svg>
      );
    case 'drink_stall':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M13 8 L15 4 L18 4" fill="none" stroke="#F2A922" strokeWidth="2" strokeLinecap="round" />
          <rect x="6.5" y="8" width="11" height="2.2" rx="1" fill="#1BA6B8" />
          <polygon points="7.5,10.2 16.5,10.2 15,20 9,20" fill="#38BDF8" />
        </svg>
      );
    case 'restroom':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="3.5" y="5" width="17" height="14" rx="3" fill="#2A9D8F" />
          <text
            x="12"
            y="15"
            textAnchor="middle"
            fill="#FFFDF7"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontWeight="700"
            fontSize="8.5"
          >
            WC
          </text>
        </svg>
      );
    case 'trash_bin':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M7 9 C7 5.5, 17 5.5, 17 9 Z" fill="#CBD5E1" stroke="#475569" strokeWidth="1.2" />
          <rect x="9.5" y="7.5" width="5" height="2" rx="0.8" fill="#1E293B" />
          <rect x="7" y="9" width="10" height="11" rx="1.8" fill="#3B82F6" />
          <line x1="10" y1="12" x2="10" y2="17.5" stroke="#BFDBFE" strokeWidth="1.3" strokeLinecap="round" />
          <line x1="14" y1="12" x2="14" y2="17.5" stroke="#BFDBFE" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case 'ice_cream_stall':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="8.5,12 15.5,12 12,21" fill="#D99B52" />
          <circle cx="9.8" cy="10" r="3" fill="#F472B6" />
          <circle cx="14.2" cy="10" r="3" fill="#FDE68A" />
          <circle cx="12" cy="7.2" r="2.8" fill="#FFFDF7" />
          <circle cx="12" cy="4.8" r="1.2" fill="#E11D48" />
        </svg>
      );
    case 'souvenir_shop':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M8 9 C8 6 16 6 16 9" fill="none" stroke="#B45309" strokeWidth="1.8" strokeLinecap="round" />
          <rect x="5" y="9" width="14" height="11" rx="2" fill="#F59E0B" />
          <path d="M12 11.5 L13.1 13.8 L15.6 14.1 L13.8 15.8 L14.2 18.2 L12 17 L9.8 18.2 L10.2 15.8 L8.4 14.1 L10.9 13.8 Z" fill="#FFFDF7" />
        </svg>
      );
    case 'pizzeria':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <path d="M12 4 L20 18.5 Q12 21 4 18.5 Z" fill="#FACC15" stroke="#D97706" strokeWidth="1.4" strokeLinejoin="round" />
          <path d="M4.5 17.5 Q12 19.8 19.5 17.5" fill="none" stroke="#B45309" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="11" r="1.6" fill="#DC2626" />
          <circle cx="9.5" cy="15" r="1.5" fill="#DC2626" />
          <circle cx="14.8" cy="14.8" r="1.5" fill="#DC2626" />
        </svg>
      );
    case 'flower_bed':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4" y="15" width="16" height="4.5" rx="1.8" fill="#8C6239" />
          <ellipse cx="12" cy="14.5" rx="7.5" ry="2.5" fill="#22C55E" />
          <circle cx="8" cy="11" r="2.3" fill="#EC4899" />
          <circle cx="8" cy="11" r="0.9" fill="#FEF08A" />
          <circle cx="12.2" cy="9.5" r="2.5" fill="#F59E0B" />
          <circle cx="12.2" cy="9.5" r="1" fill="#FFFDF7" />
          <circle cx="16.2" cy="11.2" r="2.2" fill="#A855F7" />
          <circle cx="16.2" cy="11.2" r="0.8" fill="#FEF08A" />
        </svg>
      );
    case 'park_tree':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="10.4" y="13.5" width="3.2" height="7" rx="1" fill="#7C4D2B" />
          <circle cx="12" cy="9.5" r="5.5" fill="#22C55E" />
          <circle cx="8.5" cy="11" r="3.6" fill="#16A34A" />
          <circle cx="15.5" cy="11" r="3.6" fill="#16A34A" />
          <circle cx="10.5" cy="7.5" r="1.2" fill="#FDE047" />
          <circle cx="14.2" cy="9.2" r="1.2" fill="#FDE047" />
        </svg>
      );
    case 'bench':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4" y="8" width="16" height="4" rx="1.2" fill="#B77942" />
          <rect x="3.5" y="12.5" width="17" height="3" rx="1" fill="#C68B53" />
          <rect x="5.5" y="15.5" width="2" height="4.5" fill="#334155" />
          <rect x="16.5" y="15.5" width="2" height="4.5" fill="#334155" />
        </svg>
      );
    case 'picnic_table':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4.5" y="10" width="15" height="3" rx="1" fill="#D99B52" />
          <rect x="3" y="14" width="5.5" height="2.4" rx="0.8" fill="#B77942" />
          <rect x="15.5" y="14" width="5.5" height="2.4" rx="0.8" fill="#B77942" />
          <rect x="10.5" y="13" width="3" height="6" fill="#475569" />
          <rect x="5" y="16.4" width="2" height="2.6" fill="#7C4D2B" />
          <rect x="17" y="16.4" width="2" height="2.6" fill="#7C4D2B" />
        </svg>
      );
    case 'food_court_umbrella':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,4 20,10 4,10" fill="#E54D3C" />
          <polygon points="12,4 14.8,10 9.2,10" fill="#FFFDF7" />
          <rect x="11.2" y="10" width="1.6" height="9" fill="#475569" />
          <rect x="7.5" y="14" width="9" height="2.2" rx="0.8" fill="#E5DDD0" />
          <rect x="4.5" y="16" width="3" height="3.5" rx="0.8" fill="#0284C7" />
          <rect x="16.5" y="16" width="3" height="3.5" rx="0.8" fill="#0284C7" />
        </svg>
      );
    case 'hedge_fence':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="3.5" y="9" width="17" height="9" rx="3" fill="#22A06B" />
          <rect x="3.5" y="14" width="17" height="4" rx="1.5" fill="#15803D" />
          <circle cx="8" cy="11.5" r="1.4" fill="#F472B6" />
          <circle cx="12.5" cy="10.8" r="1.4" fill="#FACC15" />
          <circle cx="16.5" cy="11.8" r="1.3" fill="#FB7185" />
        </svg>
      );
    case 'lamp_post':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="11" y="9" width="2" height="10.5" fill="#334155" />
          <rect x="8.5" y="19" width="7" height="2" rx="1" fill="#475569" />
          <circle cx="12" cy="7.5" r="3.4" fill="#FEF08A" stroke="#D97706" strokeWidth="1.4" />
          <path d="M9.5 4.8 L12 3 L14.5 4.8 Z" fill="#334155" />
        </svg>
      );
    case 'park_arch':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4.5" y="8" width="2.8" height="12" rx="0.8" fill="#E6D8C0" stroke="#9C8E72" strokeWidth="0.9" />
          <rect x="16.7" y="8" width="2.8" height="12" rx="0.8" fill="#E6D8C0" stroke="#9C8E72" strokeWidth="0.9" />
          <rect x="3.5" y="5" width="17" height="4" rx="1.5" fill="#E54D3C" />
          <circle cx="9" cy="10.2" r="1.2" fill="#FACC15" />
          <circle cx="12" cy="10.7" r="1.2" fill="#38BDF8" />
          <circle cx="15" cy="10.2" r="1.2" fill="#F472B6" />
        </svg>
      );
    case 'fountain':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <ellipse cx="12" cy="17.5" rx="8" ry="2.8" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.2" />
          <ellipse cx="12" cy="17" rx="6.2" ry="1.8" fill="#38BDF8" />
          <rect x="10.6" y="10.5" width="2.8" height="6" fill="#94A3B8" />
          <path d="M12 10.5 Q9 5.5 7 11 M12 10.5 Q15 5.5 17 11 M12 10.5 L12 5" fill="none" stroke="#0EA5E9" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'statue':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="6.5" y="16.5" width="11" height="4" rx="1" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.1" />
          <path d="M12 4.5 L13.8 8.5 L18 9 L14.8 11.8 L15.7 16 L12 13.8 L8.3 16 L9.2 11.8 L6 9 L10.2 8.5 Z" fill="#F59E0B" stroke="#B45309" strokeWidth="1" />
        </svg>
      );
    case 'park_map':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="10.8" y="13" width="2.4" height="7" fill="#475569" />
          <rect x="5" y="5" width="14" height="9" rx="1.8" fill="#0EA5E9" stroke="#FFFDF7" strokeWidth="1.2" />
          <rect x="7.5" y="7.5" width="3.5" height="3.5" fill="#FACC15" />
          <rect x="13" y="7.5" width="3.5" height="3.5" fill="#34D399" />
        </svg>
      );
    case 'cherry_tree':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="10.4" y="13.5" width="3.2" height="7" rx="1" fill="#7C4D2B" />
          <circle cx="12" cy="9.5" r="5.5" fill="#F472B6" />
          <circle cx="8.5" cy="11" r="3.4" fill="#EC4899" />
          <circle cx="15.5" cy="11" r="3.4" fill="#EC4899" />
          <circle cx="11" cy="7.5" r="2" fill="#FBCFE8" />
        </svg>
      );
    case 'koi_pond':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <ellipse cx="12" cy="14" rx="8.5" ry="4.8" fill="#0284C7" stroke="#94A3B8" strokeWidth="1.6" />
          <ellipse cx="10.5" cy="13.5" rx="4.5" ry="2.2" fill="#38BDF8" />
          <circle cx="15" cy="14.5" r="1.6" fill="#22C55E" />
        </svg>
      );
    case 'festival_banners':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <rect x="4.5" y="6" width="2" height="14" fill="#78716C" />
          <rect x="17.5" y="6" width="2" height="14" fill="#78716C" />
          <path d="M5.5 7 Q12 11 18.5 7" fill="none" stroke="#334155" strokeWidth="1.2" />
          <polygon points="7.5,8 10,8.5 8.5,12" fill="#EF4444" />
          <polygon points="11,8.8 13,8.8 12,12.5" fill="#FACC15" />
          <polygon points="14,8.5 16.5,8 15.5,12" fill="#38BDF8" />
        </svg>
      );
    case 'garden_gazebo':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,4 21,10.5 3,10.5" fill="#D97706" />
          <line x1="6.5" y1="10.5" x2="6.5" y2="18" stroke="#94A3B8" strokeWidth="1.8" />
          <line x1="17.5" y1="10.5" x2="17.5" y2="18" stroke="#94A3B8" strokeWidth="1.8" />
          <rect x="4.5" y="17.5" width="15" height="2.8" rx="1" fill="#CBD5E1" />
        </svg>
      );
    case 'sun_obelisk':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,3.5 14.5,17 9.5,17" fill="#FDE68A" stroke="#D97706" strokeWidth="1.2" />
          <rect x="7.5" y="17" width="9" height="3.2" rx="0.8" fill="#CBD5E1" />
        </svg>
      );
    case 'light_fountain':
      return (
        <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
          <polygon points="12,17 5,5 19,5" fill="#A855F7" opacity="0.55" />
          <polygon points="12,17 8,4 16,4" fill="#38BDF8" opacity="0.65" />
          <rect x="7" y="16.5" width="10" height="3.5" rx="1" fill="#1E293B" />
        </svg>
      );
  }
});

const CATEGORY_LISTS: Record<ToolbarCategory, BuildableKind[]> = {
  ride: ALL_RIDE_KINDS,
  service: ALL_SERVICE_KINDS,
  scenery: ALL_SCENERY_KINDS,
};

const CATEGORY_LABELS: Record<ToolbarCategory, string> = {
  ride: 'Atrações',
  service: 'Serviços',
  scenery: 'Paisagem',
};

const BuildToolbarComponent: React.FC<BuildToolbarProps> = ({
  activeTool,
  activeCategory,
  money,
  parkLevel,
  isSandbox,
  isMoving,
  pathStyle,
  placementRotation,
  hiddenOnMobile = false,
  gamepadActive = false,
  onSelectCategory,
  onSelectTool,
  onSelectPathStyle,
  onRotatePlacement,
  onClickLockedItem,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [showFutureLocked, setShowFutureLocked] = useState(false);

  useEffect(() => {
    if (gamepadActive && collapsed) {
      setCollapsed(false);
    }
  }, [activeTool, activeCategory, gamepadActive, collapsed]);

  const allCategoryItems = CATEGORY_LISTS[activeCategory];
  const visibleCategoryItems =
    isSandbox || showFutureLocked
      ? allCategoryItems
      : allCategoryItems.filter((k) => BUILDING_CATALOG[k].unlockLevel <= parkLevel + 1);
  const hiddenFutureCount = allCategoryItems.length - visibleCategoryItems.length;

  const countUnlocked = (cat: ToolbarCategory) =>
    isSandbox
      ? CATEGORY_LISTS[cat].length
      : CATEGORY_LISTS[cat].filter((k) => BUILDING_CATALOG[k].unlockLevel <= parkLevel).length;

  const canRotateCurrentTool =
    isMoving ||
    (activeTool !== 'select' &&
      activeTool !== 'path' &&
      activeTool !== 'move' &&
      activeTool !== 'demolish');

  const rotLabels = ['Sul', 'Oeste', 'Norte', 'Leste'];

  if (collapsed) {
    return (
      <div
        className={`fixed bottom-[calc(0.5rem+env(safe-area-inset-bottom))] sm:bottom-2.5 left-1/2 -translate-x-1/2 z-20 ${
          hiddenOnMobile ? 'hidden sm:flex' : 'flex'
        } pointer-events-auto`}
      >
        <button
          type="button"
          aria-expanded={false}
          aria-label="Expandir barra de construção"
          onClick={() => setCollapsed(false)}
          className="park-panel park-btn h-10 px-4 rounded-xl text-xs font-bold text-[#2B2A27] hover:bg-[#F5EFE2] inline-flex items-center gap-2 cursor-pointer"
        >
          <Hammer className="w-3.5 h-3.5 text-[#E54D3C]" />
          <span>Construir</span>
          <ChevronUp className="w-3.5 h-3.5 text-[#6E695E]" />
        </button>
      </div>
    );
  }

  return (
    <div
      role="toolbar"
      aria-label="Barra de construção"
      className={`fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] sm:bottom-[max(0.625rem,env(safe-area-inset-bottom))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] left-[max(0.5rem,env(safe-area-inset-left))] right-[max(0.5rem,env(safe-area-inset-right))] sm:left-[max(0.625rem,env(safe-area-inset-left))] sm:right-[max(0.625rem,env(safe-area-inset-right))] z-20 ${
        hiddenOnMobile ? 'hidden sm:flex landscape-short:hidden' : 'flex'
      } flex-col items-center gap-1.5 landscape-short:gap-1 pointer-events-none`}
    >
      {/* Slim Category Selector + Contextual Path Style / Rotate Controls */}
      <div className="flex items-center gap-1.5 landscape-short:gap-1 pointer-events-auto max-w-full overflow-x-auto no-scrollbar touch-scroll-x">
        <div className="park-panel rounded-xl landscape-short:rounded-lg p-1 landscape-short:p-0.5 flex items-center gap-1 landscape-short:gap-0.5 shrink-0">
          {(['ride', 'service', 'scenery'] as ToolbarCategory[]).map((cat) => {
            const isCurrent = activeCategory === cat;
            const unlocked = countUnlocked(cat);
            const total = CATEGORY_LISTS[cat].length;

            return (
              <button
                key={cat}
                type="button"
                aria-pressed={isCurrent}
                aria-label={`Categoria ${CATEGORY_LABELS[cat]}, ${unlocked} de ${total} itens desbloqueados (B alterna)`}
                onClick={() => onSelectCategory(cat)}
                title={`${CATEGORY_LABELS[cat]} (B para alternar)`}
                className={`park-btn h-8 sm:h-7 landscape-short:h-6 px-3 landscape-short:px-2 rounded-lg landscape-short:rounded-md text-xs landscape-short:text-[11px] font-bold inline-flex items-center gap-1.5 landscape-short:gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  isCurrent
                    ? 'bg-[#E54D3C] text-[#FFFDF7] shadow-xs'
                    : 'text-[#4F4B42] hover:text-[#2B2A27] hover:bg-[#EFE9DA]'
                }`}
              >
                <span>{CATEGORY_LABELS[cat]}</span>
                <span
                  className={`font-mono-num text-[10.5px] landscape-short:text-[9.5px] ${
                    isCurrent ? 'text-[#FFE2DD]' : 'text-[#8A8375]'
                  }`}
                >
                  {unlocked}/{total}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            aria-expanded={true}
            onClick={() => setCollapsed(true)}
            title="Recolher barra de construção"
            aria-label="Recolher barra de construção"
            className="park-btn h-8 sm:h-7 w-7 rounded-lg text-[#6E695E] hover:text-[#2B2A27] hover:bg-[#EFE9DA] inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        {activeTool === 'path' && (
          <div className="park-panel rounded-xl landscape-short:rounded-lg p-1 landscape-short:p-0.5 flex items-center gap-1 landscape-short:gap-0.5 shrink-0">
            {(['stone', 'brick', 'wood', 'bridge'] as PathStyle[]).map((styleId) => {
              const info = PATH_STYLES_CATALOG[styleId];
              const selected = pathStyle === styleId;
              return (
                <button
                  key={styleId}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`Piso de caminho: ${info.label}${selected ? ' (selecionado)' : ''}`}
                  onClick={() => onSelectPathStyle(styleId)}
                  title={`Piso de ${info.label} (repintar caminho existente é grátis)`}
                  className={`park-btn h-8 sm:h-7 landscape-short:h-6 px-2.5 landscape-short:px-2 rounded-lg landscape-short:rounded-md text-xs landscape-short:text-[11px] font-semibold inline-flex items-center gap-1.5 landscape-short:gap-1 cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'bg-[#2B2A27] text-[#FFFDF7]'
                      : 'text-[#4F4B42] hover:bg-[#EFE9DA]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                    style={{ backgroundColor: info.top }}
                  />
                  <span>{info.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {canRotateCurrentTool && (
          <button
            type="button"
            onClick={onRotatePlacement}
            aria-label={`Girar direção da construção, virada para ${rotLabels[placementRotation]} (R)`}
            title="Girar direção da construção (R)"
            className="park-panel park-btn h-10 sm:h-9 landscape-short:h-7 px-3 landscape-short:px-2.5 rounded-xl landscape-short:rounded-lg text-xs landscape-short:text-[11px] font-bold text-[#2B2A27] hover:bg-[#F5EFE2] inline-flex items-center gap-1.5 landscape-short:gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCw className="w-3.5 h-3.5 text-[#E54D3C]" />
            <span>Girar ({rotLabels[placementRotation]})</span>
            <span className="hidden sm:inline touch-device:hidden landscape-short:hidden font-mono-num text-[10.5px] text-[#8A8375]">R</span>
          </button>
        )}
      </div>

      {/* Main Tool Dock */}
      <div className="park-panel rounded-2xl landscape-short:rounded-xl p-1.5 landscape-short:p-1 flex items-center gap-1 landscape-short:gap-0.5 overflow-x-auto no-scrollbar touch-scroll-x max-w-full pointer-events-auto">
        {/* Core Utilities Grouped Together: Inspect + Path + Move + Demolish */}
        <ToolButton
          id="select"
          label="Inspecionar"
          hotkey="Q"
          active={activeTool === 'select'}
          unaffordable={false}
          lockedLevel={null}
          onClick={() => onSelectTool('select')}
        />
        <ToolButton
          id="path"
          label="Caminho"
          hotkey="1"
          cost={PATH_COST}
          active={activeTool === 'path'}
          unaffordable={money < PATH_COST}
          lockedLevel={null}
          onClick={() => onSelectTool('path')}
        />
        <ToolButton
          id="move"
          label="Mover"
          hotkey="M"
          active={activeTool === 'move'}
          unaffordable={false}
          lockedLevel={null}
          onClick={() => onSelectTool('move')}
        />
        <ToolButton
          id="demolish"
          label="Demolir"
          hotkey="X"
          active={activeTool === 'demolish'}
          unaffordable={false}
          lockedLevel={null}
          onClick={() => onSelectTool('demolish')}
        />

        <div className="w-px h-9 landscape-short:h-7 bg-[#E3DBC9] mx-0.5 shrink-0" aria-hidden="true" />

        {/* Active Category Items */}
        {visibleCategoryItems.map((kind, idx) => {
          const def = BUILDING_CATALOG[kind];
          const isLocked = !isSandbox && def.unlockLevel > parkLevel;
          const hotkey = String(idx + 2);
          return (
            <ToolButton
              key={kind}
              id={kind}
              label={def.shortName}
              hotkey={hotkey}
              cost={def.cost}
              active={activeTool === kind}
              unaffordable={!isLocked && money < def.cost}
              lockedLevel={isLocked ? def.unlockLevel : null}
              tooltip={
                isLocked
                  ? `${def.name} — Desbloqueia no Nível ${def.unlockLevel}`
                  : `${def.name} (${hotkey}) — R$ ${def.cost}`
              }
              onClick={() => {
                if (isLocked) {
                  onClickLockedItem(def.unlockLevel);
                } else {
                  onSelectTool(kind);
                }
              }}
            />
          );
        })}
        
        {!isSandbox && (hiddenFutureCount > 0 || showFutureLocked) && (
          <button
            type="button"
            aria-expanded={showFutureLocked}
            aria-label={
              showFutureLocked
                ? 'Ocultar itens de níveis futuros'
                : `Mostrar mais ${hiddenFutureCount} itens de níveis futuros`
            }
            onClick={() => setShowFutureLocked((prev) => !prev)}
            title={
              showFutureLocked
                ? 'Ocultar itens de níveis futuros'
                : `Mostrar mais ${hiddenFutureCount} itens de níveis futuros`
            }
            className="park-btn flex flex-col items-center justify-center min-w-[52px] landscape-short:min-w-[44px] h-[58px] landscape-short:h-[46px] px-1.5 rounded-xl landscape-short:rounded-lg border border-dashed border-[#D7CEBC] hover:bg-[#F5EFE2] text-[#6E695E] cursor-pointer shrink-0"
          >
            <Lock className="w-3.5 h-3.5 text-[#8A8375]" />
            <span className="text-[10px] landscape-short:text-[9px] font-bold mt-1 landscape-short:mt-0.5 whitespace-nowrap">
              {showFutureLocked ? 'Menos' : `+${hiddenFutureCount}`}
            </span>
          </button>
        )}
      </div>
    </div>
  );
};

interface ToolButtonProps {
  id: ToolId;
  label: string;
  hotkey: string;
  cost?: number;
  active: boolean;
  unaffordable: boolean;
  lockedLevel: number | null;
  tooltip?: string;
  onClick: () => void;
}

const ToolButton: React.FC<ToolButtonProps> = ({
  id,
  label,
  hotkey,
  cost,
  active,
  unaffordable,
  lockedLevel,
  tooltip,
  onClick,
}) => {
  const isLocked = lockedLevel !== null;
  const btnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (active && btnRef.current) {
      btnRef.current.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [active]);

  return (
    <button
      ref={btnRef}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={
        isLocked
          ? `${label}, bloqueado até o nível ${lockedLevel}`
          : `${label}${cost !== undefined ? `, custa R$ ${cost}` : ''}${unaffordable ? ', sem dinheiro suficiente' : ''} (tecla ${hotkey})`
      }
      title={tooltip ?? `${label} (${hotkey})${cost ? ` — R$ ${cost}` : ''}`}
      className={`park-btn relative flex flex-col items-center justify-center min-w-[64px] sm:min-w-[72px] landscape-short:min-w-[56px] h-[58px] landscape-short:h-[46px] px-1.5 landscape-short:px-1 rounded-xl landscape-short:rounded-lg border cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-[#2B2A27] ${
        active
          ? 'bg-[#FFF3D1] border-[#E54D3C] text-[#2B2A27] shadow-[inset_0_0_0_1px_#E54D3C]'
          : isLocked
            ? 'bg-[#F4EFE3]/70 border-transparent hover:bg-[#ECE5D5] text-[#7A7468]'
            : 'bg-transparent border-transparent hover:bg-[#F5EFE2] text-[#3D3A34]'
      } ${unaffordable && !active ? 'opacity-65' : ''}`}
    >
      <span className="hidden sm:inline touch-device:hidden landscape-short:hidden absolute top-1 left-1.5 text-[10px] font-mono-num font-semibold text-[#8A8375]">
        {hotkey}
      </span>
      {isLocked && (
        <Lock className="w-3 h-3 landscape-short:w-2.5 landscape-short:h-2.5 text-[#B45309] absolute top-1.5 right-1.5 landscape-short:top-1 landscape-short:right-1" aria-hidden="true" />
      )}
      <div className={`mt-0.5 landscape-short:mt-0 landscape-short:scale-85 ${isLocked ? 'opacity-45 grayscale-[35%]' : ''}`}>
        <ToolGlyph kind={id} />
      </div>
      <span className="text-[10.5px] landscape-short:text-[9.5px] font-semibold leading-tight whitespace-nowrap mt-0.5 landscape-short:mt-0">
        {label}
      </span>
      {isLocked ? (
        <span className="font-mono-num text-[10px] landscape-short:text-[9px] font-bold leading-none mt-0.5 landscape-short:mt-0 text-[#B45309]">
          Nv. {lockedLevel}
        </span>
      ) : (
        cost !== undefined && (
          <span
            className={`font-mono-num text-[10px] landscape-short:text-[9px] font-bold leading-none mt-0.5 landscape-short:mt-0 ${
              unaffordable ? 'text-[#DC2626]' : 'text-[#5C574D]'
            }`}
          >
            R$ {cost}
          </span>
        )
      )}
    </button>
  );
};

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const BuildToolbar = React.memo(BuildToolbarComponent);
