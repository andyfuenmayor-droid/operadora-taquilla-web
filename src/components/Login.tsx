import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { Lock, User, ArrowRight, AlertCircle, ShieldCheck, Globe } from 'lucide-react';
import { Logo } from './Common/Logo';
import { ThemeToggle } from './Common/ThemeToggle';

export const Login: React.FC = () => {
  const { login } = useAuth();
  const [usuario, setUsuario] = useState('');
  const [clave, setClave] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuario.trim() || !clave.trim()) {
      setErrorMsg('Por favor complete todos los campos.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    const result = await login(usuario, clave);
    if (!result.success) {
      setErrorMsg(result.message || 'Credenciales inválidas.');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full grid grid-cols-1 lg:grid-cols-2 bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-50 transition-colors">
      {/* Left Pane: Clean Sober Form */}
      <div className="flex flex-col justify-between p-6 sm:p-10 lg:p-14 bg-white dark:bg-zinc-950 relative">
        <div className="flex items-center justify-between">
          <Logo className="h-8 w-auto" />
          <ThemeToggle />
        </div>

        <div className="w-full max-w-sm mx-auto my-12">
          <div className="mb-8">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-500/30 mb-3">
              Taquilla Web POS V2.0
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              Iniciar sesión
            </h1>
            <p className="text-sm text-slate-500 dark:text-zinc-400 mt-1.5">
              Ingresa tus credenciales de terminal para acceder al sistema.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-6 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs font-medium flex items-start gap-2.5 animate-fadeIn">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
              <div className="leading-snug">{errorMsg}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                Usuario o Terminal
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 dark:text-zinc-500">
                  <User className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <input
                  type="text"
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  placeholder="Ej. agencia1 o cajero_01"
                  autoComplete="username"
                  className="w-full bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-zinc-50 placeholder-slate-400 dark:placeholder-zinc-500 transition-all focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1.5">
                Clave de Acceso
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400 dark:text-zinc-500">
                  <Lock className="w-4 h-4" strokeWidth={1.5} />
                </div>
                <input
                  type="password"
                  value={clave}
                  onChange={(e) => setClave(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="w-full bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm font-mono text-slate-900 dark:text-zinc-50 placeholder-slate-400 dark:placeholder-zinc-500 transition-all focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-4 rounded-xl shadow-xs transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed text-sm"
            >
              {loading ? (
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Verificando acceso...</span>
                </div>
              ) : (
                <>
                  <span>Iniciar Sesión</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                </>
              )}
            </button>
          </form>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400 dark:text-zinc-500 border-t border-slate-100 dark:border-white/5 pt-4">
          <span>Multibanca Express</span>
          <span className="font-mono">taq.multibancaexpress.com</span>
        </div>
      </div>

      {/* Right Pane: Architectural Midnight Indigo Panel (Desktop only) */}
      <div className="hidden lg:flex flex-col justify-between p-14 bg-slate-950 text-white relative overflow-hidden border-l border-white/10">
        {/* Subtle radial indigo backdrop */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 75% 20%, rgba(79, 70, 229, 0.24), transparent 55%), radial-gradient(circle at 20% 85%, rgba(37, 99, 235, 0.14), transparent 50%)',
          }}
        />
        <div
          className="absolute inset-0 pointer-events-none opacity-[0.06]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.4) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        <div className="relative z-10 flex items-center justify-between">
          <Logo className="h-9 w-auto" variant="dark" />
          <span className="px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-white/5 border border-white/10 text-indigo-300">
            V2.0
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <div className="space-y-3">
            <h2 className="text-3xl font-bold tracking-tight text-white leading-tight">
              Infraestructura operativa de liquidación y tesorería en tiempo real.
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Control unificado de ventas, conciliación multimoneda, custodia en ruta y cierres diarios para tu red de agencias.
            </p>
          </div>

          <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3 backdrop-blur-xs">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Estado del Canal</span>
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                Conexión Cifrada
              </span>
            </div>
            <div className="border-t border-white/10 pt-3 grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-slate-400">Endpoint</div>
                <div className="font-mono text-white mt-0.5 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-indigo-400" strokeWidth={1.5} />
                  <span>taq.multibancaexpress.com</span>
                </div>
              </div>
              <div>
                <div className="text-slate-400">Protocolo</div>
                <div className="font-mono text-white mt-0.5 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" strokeWidth={1.5} />
                  <span>TLS 1.3 / Realtime</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-500 font-mono">
          <span>MULTIBANCA EXPRESS &bull; POS</span>
          <span>&copy; {new Date().getFullYear()}</span>
        </div>
      </div>
    </div>
  );
};

export default Login;
