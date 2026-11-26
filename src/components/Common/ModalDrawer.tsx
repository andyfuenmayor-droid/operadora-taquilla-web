import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'md' | 'lg' | 'xl';
}

/**
 * Contenedor adaptativo Neo-Banking:
 * - Escritorio (md+): Panel lateral deslizable (Slide-over Drawer) desde la derecha.
 * - Móvil (< md): Bottom Sheet anclado abajo con bordes superiores redondeados (rounded-t-2xl).
 */
export const ModalDrawer: React.FC<ModalDrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  children,
  footer,
  size = 'md',
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const widthClass =
    size === 'xl'
      ? 'md:max-w-3xl'
      : size === 'lg'
      ? 'md:max-w-2xl'
      : 'md:max-w-lg';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-stretch md:justify-end animate-fadeIn"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${widthClass} bg-white dark:bg-zinc-900 border-t md:border-t-0 md:border-l border-slate-200/80 dark:border-white/10 rounded-t-2xl md:rounded-none md:rounded-l-2xl shadow-2xl flex flex-col max-h-[90vh] md:max-h-full md:h-full overflow-hidden`}
      >
        {/* Mobile grab handle */}
        <div className="md:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-zinc-900">
          <div className="flex items-center gap-3 min-w-0">
            {icon && (
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-zinc-800 border border-slate-200/80 dark:border-white/10 flex items-center justify-center text-slate-500 dark:text-zinc-400 shrink-0">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-50 truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto flex-1">
          {children}
        </div>

        {/* Optional Footer */}
        {footer && (
          <div className="px-5 py-3.5 border-t border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-zinc-950/60 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
