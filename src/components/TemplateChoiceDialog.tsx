import React from 'react';

export interface TemplateChoiceAction {
  label: string;
  variant: 'danger' | 'neutral' | 'cancel';
  onClick: () => void;
}

interface TemplateChoiceDialogProps {
  title: string;
  message: string;
  actions: TemplateChoiceAction[];
  onClose: () => void;
}

const variantClass: Record<TemplateChoiceAction['variant'], string> = {
  danger: 'border-[#8B431C] bg-[#B85B2B] text-white hover:bg-[#A85F2A]',
  neutral: 'border-[#D8AE77] bg-[#FFFDF8] text-[#6A432D] hover:bg-white',
  cancel: 'border-[#D0B08D] bg-white text-[#6C3C2B]',
};

// Choix explicite entre plusieurs issues (ex. vider la trame et Calcul vente ratio, ou
// seulement la trame). Fermer la fenêtre revient à annuler : rien n'est modifié.
const TemplateChoiceDialog: React.FC<TemplateChoiceDialogProps> = ({ title, message, actions, onClose }) => (
  <div
    className="fixed inset-0 z-[10000] flex items-center justify-center bg-[#2F1D14]/55 p-4"
    role="dialog"
    aria-modal="true"
    aria-label={title}
    onClick={onClose}
  >
    <div
      className="w-full max-w-lg rounded-[24px] border border-[#C89245] bg-[#FFF7EA] p-5 shadow-[0_24px_60px_rgba(54,24,12,0.35)]"
      onClick={(event) => event.stopPropagation()}
    >
      <h2 className="text-xl font-black text-[#2F1D14]">{title}</h2>
      <p className="mt-2 text-sm font-semibold text-[#6A432D]">{message}</p>
      <div className="mt-4 flex flex-col gap-2">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            onClick={action.onClick}
            className={`rounded-xl border px-4 py-2 text-left text-[12px] font-black uppercase tracking-[0.06em] ${variantClass[action.variant]}`}
          >
            {action.label}
          </button>
        ))}
      </div>
    </div>
  </div>
);

export default TemplateChoiceDialog;
