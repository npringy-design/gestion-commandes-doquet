// Styles communs des écrans de la trame de commande.
export const cardClass = 'mb-6 rounded-[24px] border border-[#D8AE77] bg-[#FFF7EA] p-6 shadow-[0_14px_30px_rgba(80,38,18,0.12)]';
export const primaryButtonClass = (enabled: boolean): string => `rounded-lg px-4 py-2 text-sm font-semibold transition ${
  enabled
    ? 'bg-[#C86F24] text-white shadow-[0_4px_0_#8B431C] hover:bg-[#B85F1D]'
    : 'cursor-not-allowed bg-[#F4E8D8] text-[#9A806A]'
}`;
export const secondaryButtonClass = 'rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-4 py-2 text-sm font-black text-[#6A432D] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50';
