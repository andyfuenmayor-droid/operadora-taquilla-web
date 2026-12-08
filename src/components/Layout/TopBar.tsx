import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { ThemeToggle } from '../Common/ThemeToggle';
import { Logo } from '../Common/Logo';
import { getViewTitle } from './navConfig';
import { formatDate, getTodayDateString } from '../../utils/formatters';
import { Calendar, Plus, LogOut, QrCode } from 'lucide-react';

interface TopBarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const TopBar: React.FC<TopBarProps> = ({ currentTab, onTabChange }) => {
  const { user, canAccessDailyCuadre, systemCycle, logout } = useAuth();
  const role = (user?.rol || 'cajero').toLowerCase();
  const viewTitle = getViewTitle(currentTab, role, canAccessDailyCuadre);
  const todayStr = getTodayDateString();

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-md border-b border-slate-200/80 dark:border-white/10 transition-colors">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        {/* Left: Mobile Logo + Desktop/Mobile View Title */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="lg:hidden shrink-0">
            <Logo className="h-7 w-auto" />
          </div>
          <div className="hidden lg:flex items-center gap-2.5 min-w-0">
            <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-zinc-50 truncate">
              {viewTitle}
            </h1>
          </div>
          <div className="lg:hidden h-4 w-px bg-slate-200 dark:bg-white/10" />
          <span className="lg:hidden text-xs font-semibold text-slate-700 dark:text-zinc-200 truncate">
            {viewTitle}
          </span>
        </div>

        {/* Right: Cycle Date + Theme Toggle + Quick Action + Mobile Logout */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200/80 dark:border-white/10 text-xs text-slate-500 dark:text-zinc-400">
            <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
            <span className="font-mono tabular-nums text-slate-700 dark:text-zinc-200 font-medium">
              {formatDate(todayStr)}
            </span>
            {systemCycle?.semana && (
              <>
                <span className="text-slate-300 dark:text-zinc-700">|</span>
                <span className="font-mono tabular-nums text-[11px]">
                  Sem. {systemCycle.semana}
                </span>
              </>
            )}
          </div>

          <ThemeToggle />

          {role === 'cobrador' ? (
            <button
              type="button"
              onClick={() => onTabChange('escaner')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Validar PIN</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onTabChange('pagos')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Pago Efectivo</span>
            </button>
          )}

          <button
            type="button"
            onClick={logout}
            title="Cerrar Sesión"
            aria-label="Cerrar Sesión"
            className="lg:hidden p-2 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-white/10 text-slate-500 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </header>
  );
};
