import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getNavItemsForRole } from './navConfig';
import { MoreHorizontal, Plus, X, LogOut } from 'lucide-react';

interface MobileNavProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const MobileNav: React.FC<MobileNavProps> = ({ currentTab, onTabChange }) => {
  const { user, agency, assignedAgencies, canAccessDailyCuadre, switchActiveAgency, systemCycle, logout } = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);

  const role = (user?.rol || 'cajero').toLowerCase();
  const items = getNavItemsForRole(role, canAccessDailyCuadre);

  // Para cobrador (1 solo item), barra compacta simple
  if (items.length <= 1) {
    const single = items[0];
    if (!single) return null;
    const Icon = single.icon;
    return (
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-t border-slate-200/80 dark:border-white/10 px-4 py-2"
      >
        <div className="flex items-center justify-around max-w-md mx-auto">
          <button
            type="button"
            onClick={() => onTabChange(single.id)}
            className="flex items-center gap-2 px-5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold shadow-xs cursor-pointer"
          >
            <Icon className="w-4 h-4" strokeWidth={1.75} />
            <span>{single.label}</span>
          </button>
          <button
            type="button"
            onClick={logout}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-rose-600 cursor-pointer"
          >
            <LogOut className="w-4 h-4" strokeWidth={1.75} />
            <span>Salir</span>
          </button>
        </div>
      </nav>
    );
  }

  // Separar acciones rápidas y el resto para evitar desbordamiento
  const quickActionItem = items.find((i) => i.id === 'pagos') || items[items.length - 1];
  const nonQuick = items.filter((i) => i.id !== quickActionItem.id);
  const primaryLeft = nonQuick.slice(0, 2);
  const primaryRight = nonQuick.slice(2, 3);
  const overflowItems = nonQuick.slice(3);
  const hasOverflowActive = overflowItems.some((i) => i.id === currentTab);

  return (
    <>
      <nav
        aria-label="Navegación móvil"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-zinc-950/95 backdrop-blur-md border-t border-slate-200/80 dark:border-white/10 px-2 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-16 max-w-lg mx-auto">
          {/* Left 2 primary items */}
          {primaryLeft.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onTabChange(item.id);
                }}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors cursor-pointer ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={isActive ? 2 : 1.5} />
                <span className="text-[10px] font-medium leading-none truncate max-w-[60px]">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {/* Center Prominent Quick Action */}
          <div className="flex flex-col items-center justify-center -mt-4">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onTabChange(quickActionItem.id);
              }}
              aria-label={quickActionItem.label}
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-md transition-all cursor-pointer ${
                currentTab === quickActionItem.id
                  ? 'bg-indigo-700 text-white ring-4 ring-indigo-600/20'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white'
              }`}
            >
              <Plus className="w-5 h-5" strokeWidth={2} />
            </button>
            <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mt-1 leading-none">
              {quickActionItem.shortLabel}
            </span>
          </div>

          {/* Right 1 primary item */}
          {primaryRight.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onTabChange(item.id);
                }}
                className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors cursor-pointer ${
                  isActive
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={isActive ? 2 : 1.5} />
                <span className="text-[10px] font-medium leading-none truncate max-w-[60px]">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {/* Overflow / More Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            className={`flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors cursor-pointer ${
              moreOpen || hasOverflowActive
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
            }`}
          >
            <MoreHorizontal className="w-5 h-5" strokeWidth={1.75} />
            <span className="text-[10px] font-medium leading-none">Más</span>
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Sheet for Overflow Modules */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end animate-fadeIn"
          onClick={() => setMoreOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full bg-white dark:bg-zinc-900 border-t border-slate-200/80 dark:border-white/10 rounded-t-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex justify-center">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-zinc-700" />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                  Módulos y Cuenta
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {user?.nombre || user?.usuario} &bull; {user?.rol || 'cajero'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Multi-Taquilla selector in Mobile */}
            {assignedAgencies.length > 1 && (
              <div className="space-y-1">
                <label className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
                  Taquilla Activa ({assignedAgencies.length})
                </label>
                <select
                  value={String(agency?.id || '')}
                  onChange={(e) => {
                    switchActiveAgency(e.target.value);
                    setMoreOpen(false);
                  }}
                  className="w-full bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 dark:text-zinc-50"
                >
                  {assignedAgencies.map((ag) => (
                    <option key={String(ag.id)} value={String(ag.id)}>
                      {ag.nombre_agencia}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Active cycle emerald badge */}
            <div className="px-3 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/20 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                <span>CICLO OPERATIVO ACTIVO</span>
              </div>
              {systemCycle?.semana && (
                <span className="text-[11px] font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                  Sem. {systemCycle.semana}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {overflowItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onTabChange(item.id);
                      setMoreOpen(false);
                    }}
                    className={`flex items-center gap-2.5 p-3 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                      isActive
                        ? 'bg-indigo-600 border-indigo-600 text-white font-semibold'
                        : 'bg-slate-50 dark:bg-zinc-950 border-slate-200/80 dark:border-white/10 text-slate-700 dark:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                logout();
              }}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-semibold cursor-pointer"
            >
              <LogOut className="w-4 h-4" strokeWidth={1.75} />
              <span>Cerrar Sesión</span>
            </button>
          </div>
        </div>
      )}
    </>
  );
};
