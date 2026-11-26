import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import { Sun, Moon } from 'lucide-react';

interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className = '', showLabel = false }) => {
  const { isLight, toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs ${
        isLight
          ? 'bg-white border-slate-200/80 text-slate-600 hover:text-slate-900 hover:bg-slate-50'
          : 'bg-zinc-900 border-white/10 text-zinc-400 hover:text-zinc-50 hover:bg-zinc-800'
      } ${className}`}
      title={isLight ? 'Cambiar a Modo Oscuro Ejecutivo' : 'Cambiar a Modo Claro Bancario'}
      aria-label={isLight ? 'Cambiar a Modo Oscuro' : 'Cambiar a Modo Claro'}
    >
      {isLight ? (
        <>
          <Moon className="w-3.5 h-3.5 text-slate-500" strokeWidth={1.75} />
          {showLabel && <span>Oscuro</span>}
          {!showLabel && <span className="hidden sm:inline text-[11px]">Oscuro</span>}
        </>
      ) : (
        <>
          <Sun className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.75} />
          {showLabel && <span>Claro</span>}
          {!showLabel && <span className="hidden sm:inline text-[11px]">Claro</span>}
        </>
      )}
    </button>
  );
};
