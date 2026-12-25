import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

/**
 * Service worker + atualização segura:
 * - Primeira instalação: o SW ativa e assume o controle (offline já na
 *   próxima abertura/recarga).
 * - Atualização com sessão aberta: o SW novo fica "waiting" e NÃO quebra a
 *   sessão em andamento. Avisamos a UI (evento `parque-solar:update-available`)
 *   e só ativamos quando o jogador clica em atualizar
 *   (`parque-solar:apply-update` → SKIP_WAITING → controllerchange → reload).
 *   Se ele ignorar, a versão nova entra naturalmente na próxima abertura.
 */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  let waitingWorker: ServiceWorker | null = null;
  let applyingUpdate = false;

  const announceUpdate = (worker: ServiceWorker | null) => {
    if (!worker) return;
    waitingWorker = worker;
    window.dispatchEvent(new CustomEvent('parque-solar:update-available'));
  };

  window.addEventListener('parque-solar:apply-update', () => {
    if (!waitingWorker) return;
    applyingUpdate = true;
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  });

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Só recarrega se foi o jogador que pediu a atualização; o claim da
    // primeira instalação não deve interromper ninguém.
    if (applyingUpdate) {
      applyingUpdate = false;
      window.location.reload();
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        // Atualização já baixada numa sessão anterior e esperando.
        if (registration.waiting && navigator.serviceWorker.controller) {
          announceUpdate(registration.waiting);
        }
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (
              installing.state === 'installed' &&
              navigator.serviceWorker.controller
            ) {
              announceUpdate(registration.waiting ?? installing);
            }
          });
        });
      })
      .catch((err) => {
        console.error('Service worker registration failed:', err);
      });
  });
}

/**
 * StrictMode ligado de propósito. Avaliação do double-invoke (só em dev;
 * produção não é afetada):
 * - Loop principal: cleanup cancela o rAF; remontar reinicia o relógio.
 * - Cena 3D: cleanup chama dispose(); criar de novo no mesmo canvas reusa o
 *   contexto WebGL.
 * - Auth/sync: cleanup desinscreve o listener e o dedup por usuário em
 *   App.tsx impede sync duplicado na remontagem.
 * - Simulação: construtor só monta o parque demo em memória.
 * Ou seja: nenhum efeito colateral irreversível é duplicado.
 */
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
