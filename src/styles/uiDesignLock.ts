/**
 * SISTEMA DE DISEÑO NEO-BANKING - MULTIBANCA EXPRESS TAQUILLA WEB POS
 * Estética Stripe / Mercury / Revolut Business
 * Claro por defecto (#F5F7FA / white) + Oscuro Ejecutivo (zinc-950 / zinc-900)
 * Primario Corporativo: Índigo (#4F46E5) / Azul Cobalto (#2563EB)
 */

export const UI_LOCK = {
  // 1. Fondos y Contenedores Principales
  pageContainer: 'space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6',
  card: 'bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-6 text-slate-900 dark:text-zinc-50 shadow-xs transition-colors',
  cardCompact: 'bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 text-slate-900 dark:text-zinc-50 shadow-xs transition-colors',
  cardSubtle: 'bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 rounded-xl p-4',

  // 2. Bloque 1 - Cabecera Estándar de Módulo
  headerCard: 'bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors',
  headerIconWrap: 'w-11 h-11 rounded-xl bg-slate-100 dark:bg-zinc-800/80 text-slate-500 dark:text-zinc-400 border border-slate-200/80 dark:border-white/10 flex items-center justify-center shrink-0',
  headerTitle: 'text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-50',
  headerSubtitle: 'text-xs text-slate-500 dark:text-zinc-400 mt-0.5',
  headerActions: 'flex items-center gap-2.5 flex-wrap',

  // 3. Bloque 2 - Grid Dinámico de KPIs / Monedas
  kpiGrid: (colsCount: number) => {
    if (colsCount <= 1) return 'grid grid-cols-1 gap-4';
    if (colsCount === 2) return 'grid grid-cols-1 sm:grid-cols-2 gap-4';
    if (colsCount === 3) return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4';
    return 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4';
  },
  kpiCard: 'bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 shadow-xs transition-colors flex flex-col justify-between',
  kpiLabel: 'text-xs font-medium text-slate-500 dark:text-zinc-400 uppercase tracking-wider',
  kpiValue: 'text-xl sm:text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50 mt-1',

  // 4. Bloque 3 - Formulario Operativo y Filtros
  formContainer: 'bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-6 shadow-xs space-y-4',
  filtersBar: 'bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3',
  input: 'w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 text-slate-900 dark:text-zinc-50 placeholder-slate-400 dark:placeholder-zinc-500 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 transition-all',
  select: 'w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 text-slate-900 dark:text-zinc-50 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 transition-all cursor-pointer',
  label: 'block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5',

  // Píldoras de Filtro
  filterPillActive: 'px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white shadow-xs transition-all cursor-pointer',
  filterPillInactive: 'px-3.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200/70 dark:bg-zinc-800/80 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 transition-all cursor-pointer',

  // 5. Botones Estandarizados (Primario Corporativo Índigo)
  buttonPrimary: 'inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl px-4 py-2.5 shadow-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm active:scale-[0.99]',
  buttonSecondary: 'inline-flex items-center justify-center gap-2 bg-white hover:bg-slate-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-zinc-200 font-medium rounded-xl px-3.5 py-2 shadow-xs transition-all cursor-pointer disabled:opacity-50 text-xs sm:text-sm',
  buttonRefresh: 'p-2 rounded-xl bg-white hover:bg-slate-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-slate-200/80 dark:border-white/10 text-slate-500 dark:text-zinc-400 transition-all cursor-pointer shadow-xs',
  buttonDanger: 'inline-flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-500 text-white font-semibold rounded-xl px-4 py-2 text-xs sm:text-sm shadow-xs transition-all cursor-pointer disabled:opacity-50',

  // 6. Bloque 4 - Tablas y Filas
  tableContainer: 'bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden transition-colors',
  table: 'w-full text-left border-collapse text-xs',
  tableThead: 'bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 border-b border-slate-200/80 dark:border-white/10 text-[11px] uppercase font-semibold tracking-wider',
  tableTheadTh: 'px-4 py-3',
  tableTh: 'px-4 py-3',
  tableRow: 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03] text-slate-900 dark:text-zinc-100 border-b border-slate-100 dark:border-white/5 transition-colors',
  tableTr: 'hover:bg-slate-50/80 dark:hover:bg-white/[0.03] text-slate-900 dark:text-zinc-100 border-b border-slate-100 dark:border-white/5 transition-colors',
  tableCell: 'px-4 py-3 text-slate-900 dark:text-zinc-100',
  tableTd: 'px-4 py-3 text-slate-900 dark:text-zinc-100',

  // 7. Banners Informativos / Alertas
  warningBanner: 'rounded-xl p-3.5 sm:p-4 flex items-start gap-3 transition-colors bg-amber-50/80 border border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-700/50 dark:text-amber-200',
  warningBannerTitle: 'text-sm font-semibold text-amber-900 dark:text-amber-200',
  warningBannerText: 'text-xs text-amber-800 dark:text-amber-300/90 mt-1 leading-relaxed',

  infoBanner: 'rounded-xl p-3.5 sm:p-4 flex items-start gap-3 transition-colors bg-slate-50 border border-slate-200/80 text-slate-700 dark:bg-zinc-900/60 dark:border-white/10 dark:text-zinc-300',
  successBanner: 'rounded-xl p-3.5 sm:p-4 flex items-start gap-3 transition-colors bg-emerald-50/80 border border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-700/50 dark:text-emerald-200',
  errorBanner: 'rounded-xl p-3.5 sm:p-4 flex items-start gap-3 transition-colors bg-rose-50/80 border border-rose-200 text-rose-900 dark:bg-rose-950/30 dark:border-rose-700/50 dark:text-rose-200',

  // 8. Modales / Drawers Estandarizados
  modalBackdrop: 'fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center md:p-4 overflow-y-auto',
  modalContent: 'bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-white/10 rounded-t-2xl md:rounded-2xl shadow-2xl w-full max-w-xl p-6 text-slate-900 dark:text-zinc-50 relative transition-all',
  modalHeader: 'flex items-center justify-between pb-4 border-b border-slate-200/80 dark:border-white/10 mb-4',
  modalTitle: 'text-base font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-2',
  modalFooter: 'flex items-center justify-end gap-3 pt-4 border-t border-slate-200/80 dark:border-white/10 mt-6',
};
