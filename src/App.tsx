import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { Login } from './components/Login';
import { Sidebar } from './components/Layout/Sidebar';
import { TopBar } from './components/Layout/TopBar';
import { MobileNav } from './components/Layout/MobileNav';
import { CashierTerminal } from './components/CashierTerminal/CashierTerminal';
import { SupervisorBoard } from './components/SupervisorBoard/SupervisorBoard';
import { CollectorPortal } from './components/CollectorPortal/CollectorPortal';
import { ToastContainer } from './components/Common/ToastContainer';

const MainLayout: React.FC = () => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [currentTab, setCurrentTab] = useState<string>('inicio');

  // Set default tab once user is loaded
  useEffect(() => {
    if (user) {
      if (user.rol === 'cobrador') {
        setCurrentTab('escaner');
      } else if (user.rol === 'grupo') {
        setCurrentTab('reporte');
      } else if (user.rol === 'supervisor_taquilla') {
        setCurrentTab('cuadre');
      } else {
        setCurrentTab('inicio');
      }
    }
  }, [user]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F5F7FA] dark:bg-zinc-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">Cargando Taquilla Web...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Login />;
  }

  const isCashierModule = [
    'cuadre',
    'inicio',
    'reporte',
    'historial',
    'gastos',
    'pagos',
    'banco'
  ].includes(currentTab);

  return (
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-zinc-950 text-slate-900 dark:text-zinc-50 flex font-sans selection:bg-indigo-600 selection:text-white transition-colors">
      {/* Global In-App Floating Toast Notifications */}
      <ToastContainer />

      {/* Desktop Fixed Sidebar (240px) */}
      <Sidebar currentTab={currentTab} onTabChange={setCurrentTab} />

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0 min-h-screen">
        <TopBar currentTab={currentTab} onTabChange={setCurrentTab} />

        <div className="flex-1 pb-24 lg:pb-8">
          {/* Cashier & Supervisor Terminal Tabs */}
          {isCashierModule && (
            <CashierTerminal currentTab={currentTab} onTabChange={setCurrentTab} />
          )}

          {/* Supervisor & Grupo Exclusive Views */}
          {currentTab === 'pizarra' && (user?.rol === 'supervisor' || user?.rol === 'admin' || user?.rol === 'grupo') && <SupervisorBoard />}

          {/* Route Collector Views */}
          {currentTab === 'escaner' && user?.rol === 'cobrador' && <CollectorPortal />}
        </div>

        <footer className="hidden lg:block py-4 px-8 border-t border-slate-200/80 dark:border-white/10 text-center text-xs text-slate-400 dark:text-zinc-500">
          Taquilla Web POS &bull; taq.multibancaexpress.com &bull; &copy; {new Date().getFullYear()} Multibanca Express
        </footer>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <MobileNav currentTab={currentTab} onTabChange={setCurrentTab} />

      {/* Hidden print container for thermal receipt 58mm roll printing */}
      <div id="thermal-printable-area" className="hidden" />
    </div>
  );
};

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <MainLayout />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
