import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { Logo } from '../Common/Logo';
import { getNavItemsForRole } from './navConfig';
import { LogOut, User as UserIcon, Coins } from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onTabChange }) => {
  const {
    user,
    agency,
    assignedAgencies,
    canAccessDailyCuadre,
    switchActiveAgency,
    systemCycle,
    assignedCurrencies,
    logout,
  } = useAuth();
  const navItems = getNavItemsForRole(user?.rol, canAccessDailyCuadre);
  const cuadreItems = navItems.filter((i) => i.section === 'cuadre');
  const opItems = navItems.filter((i) => i.section !== 'cuadre');
  const roleLabel =
    user?.rol === 'supervisor_taquilla' ? 'Sup. Taquilla' : user?.rol || 'cajero';

  return (
    <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 lg:left-0 z-40 bg-white dark:bg-zinc-900/90 border-r border-slate-200/80 dark:border-white/10 transition-colors">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200/80 dark:border-white/10 shrink-0">
        <Logo className="h-8 w-auto" />
      </div>

      {/* Agency (or Multi-Taquilla Switcher) & Assigned Currencies */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-white/10 space-y-2 shrink-0">
        {assignedAgencies.length > 1 ? (
          <div className="space-y-1">
            <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
              Taquilla Activa ({assignedAgencies.length})
            </label>
            <select
              value={String(agency?.id || '')}
              onChange={(e) => switchActiveAgency(e.target.value)}
              className="w-full bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-50 focus:outline-none focus:border-indigo-600 cursor-pointer"
            >
              {assignedAgencies.map((ag) => (
                <option key={String(ag.id)} value={String(ag.id)}>
                  {ag.nombre_agencia}
                </option>
              ))}
            </select>
          </div>
        ) : (
          agency?.nombre_agencia && (
            <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 truncate">
              Terminal: <span className="font-semibold text-slate-800 dark:text-zinc-200">{agency.nombre_agencia}</span>
            </div>
          )
        )}
        {assignedCurrencies.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Coins className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400 shrink-0" strokeWidth={1.5} />
            {assignedCurrencies.map((curr) => (
              <span
                key={curr}
                className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200/80 dark:border-white/10"
              >
                {curr}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Navegación principal">
        {cuadreItems.length > 0 && (
          <div className="pb-3 mb-2 border-b border-slate-100 dark:border-white/5 space-y-1">
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-indigo-500 dark:text-indigo-400">
              Cuadre Interno
            </div>
            {cuadreItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'bg-indigo-600 text-white font-semibold shadow-xs'
                      : 'text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-indigo-50/70 dark:hover:bg-indigo-500/10'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-indigo-500 dark:text-indigo-400'}`}
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
          {cuadreItems.length > 0 ? 'Operaciones CMS' : 'Operaciones'}
        </div>
        {opItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                isActive
                  ? 'bg-indigo-600 text-white font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 hover:bg-slate-100/80 dark:hover:bg-white/5'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400 dark:text-zinc-400'}`}
                strokeWidth={1.75}
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Cycle Badge + Compact User Card */}
      <div className="p-3 border-t border-slate-200/80 dark:border-white/10 space-y-2.5 shrink-0">
        {/* Strict Semantic Emerald: CICLO OPERATIVO ACTIVO */}
        <div className="px-3 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/20">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0" />
            <span>Ciclo Operativo Activo</span>
          </div>
          {systemCycle && (
            <div className="mt-0.5 text-[11px] font-mono tabular-nums text-emerald-800 dark:text-emerald-300/90 truncate">
              Sem. {systemCycle.semana || 'Actual'} &bull; {systemCycle.desde}
            </div>
          )}
        </div>

        {/* User / Cashier Card + Logout */}
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950/80 border border-slate-200/80 dark:border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-500/30 flex items-center justify-center shrink-0">
              <UserIcon className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-zinc-50 truncate leading-tight">
                {user?.nombre || user?.usuario}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500 dark:text-zinc-400">
                  {roleLabel}
                </span>
                {user?.usuario && (
                  <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500 truncate">
                    @{user.usuario}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            title="Cerrar Sesión"
            aria-label="Cerrar Sesión"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:text-zinc-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </aside>
  );
};
