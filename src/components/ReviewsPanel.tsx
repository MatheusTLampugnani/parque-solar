import React from 'react';
import { MessageSquareText, Star, X } from 'lucide-react';
import { ParkReview } from '../game/types';

interface ReviewsPanelProps {
  reviews: ParkReview[];
  averageRating: number;
  onClose: () => void;
}

const ReviewsPanelComponent: React.FC<ReviewsPanelProps> = ({
  reviews,
  averageRating,
  onClose,
}) => {
  return (
    <aside
      aria-label="Avaliações dos visitantes"
      data-gamepad-scope="panel"
      className="fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-30 max-h-[66dvh] sm:inset-x-auto sm:bottom-auto sm:top-[62px] sm:right-[max(0.625rem,env(safe-area-inset-right))] sm:z-20 sm:w-[330px] sm:max-h-[calc(100dvh-182px)] landscape-short:inset-x-auto landscape-short:top-[max(2.75rem,calc(env(safe-area-inset-top)+2.4rem))] landscape-short:right-[max(0.5rem,env(safe-area-inset-right))] landscape-short:bottom-[max(0.375rem,env(safe-area-inset-bottom))] landscape-short:max-h-none landscape-short:w-[min(330px,48vw)] landscape-short:p-3 landscape-short:gap-2 landscape-short:z-30 park-panel rounded-2xl landscape-short:rounded-xl p-4 flex flex-col gap-3 pointer-events-auto"
    >
      <div className="w-10 h-1 rounded-full bg-[#D7CEBC] mx-auto -mb-1 sm:hidden landscape-short:hidden shrink-0" aria-hidden="true" />
      <div className="flex items-start justify-between gap-2 shrink-0">
        <div>
          <h2 className="font-display font-bold text-lg leading-tight text-[#2B2A27] flex items-center gap-1.5">
            <MessageSquareText className="w-4.5 h-4.5 text-[#E54D3C]" />
            Avaliações do Parque
          </h2>
          <p className="text-xs text-[#6E695E] mt-0.5">
            {reviews.length > 0 ? (
              <>
                Média{' '}
                <span className="font-mono-num font-bold text-[#2B2A27]">
                  {averageRating.toFixed(1).replace('.', ',')}/5
                </span>{' '}
                · {reviews.length} {reviews.length === 1 ? 'opinião' : 'opiniões'}
              </>
            ) : (
              'Visitantes deixam comentários ao sair do parque.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar avaliações"
          data-gamepad-ignore
          className="park-btn h-10 w-10 sm:h-8 sm:w-8 rounded-lg hover:bg-[#EFE9DA] inline-flex items-center justify-center text-[#5C574D] cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="overflow-y-auto touch-scroll-y pr-0.5 space-y-2.5 min-h-0 flex-1">
        {reviews.length === 0 ? (
          <div className="rounded-xl bg-[#F5EFE2] p-4 text-center text-xs text-[#6E695E]">
            Nenhuma avaliação recebida ainda. Aguarde os primeiros visitantes concluírem o passeio!
          </div>
        ) : (
          reviews.map((rev) => (
            <article
              key={rev.id}
              className="rounded-xl bg-[#F8F3E8] border border-[#E6DFCE] p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#2B2A27] truncate">
                  {rev.visitorName}
                </span>
                <div className="flex items-center gap-0.5 shrink-0" role="img" aria-label={`Nota ${rev.rating} de 5 estrelas`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      className={`w-3 h-3 ${
                        n <= rev.rating
                          ? 'fill-[#F2A922] text-[#D98B0A]'
                          : 'text-[#D6CEBC]'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[#3F3C35]">“{rev.comment}”</p>

              <div className="text-[11px] text-[#7A7468]">
                Dia {rev.day} · {rev.timeLabel}
              </div>
            </article>
          ))
        )}
      </div>
    </aside>
  );
};

// Memo: o App re-renderiza a cada snapshot do HUD; painéis só refazem
// o trabalho quando as props deles realmente mudam.
export const ReviewsPanel = React.memo(ReviewsPanelComponent);
