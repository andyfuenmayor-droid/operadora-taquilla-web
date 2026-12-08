import React, { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { HomeDashboard } from '../HomeDashboard/HomeDashboard';
import { DateRangeReportTab } from '../DateRangeReport/DateRangeReportTab';
import { GroupReportTab } from '../GroupReport/GroupReportTab';
import { ExpensesTab } from './ExpensesTab';
import { PaymentsTab } from './PaymentsTab';
import { BankTransfersTab } from './BankTransfersTab';
import { AgencyCycleHistoryTab } from './AgencyCycleHistoryTab';
import { DailyCuadreTab } from './DailyCuadreTab';

interface CashierTerminalProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const CashierTerminal: React.FC<CashierTerminalProps> = ({ currentTab, onTabChange }) => {
  const { user, canAccessDailyCuadre } = useAuth();
  const role = (user?.rol || 'cajero').toLowerCase();

  // Permisos de módulos por rol
  const allTabs = ['inicio', 'reporte', 'historial', 'gastos', 'pagos', 'banco', 'escaner'];
  if (canAccessDailyCuadre) {
    allTabs.unshift('cuadre');
  }
  const allowedTabsByRole: Record<string, string[]> = {
    cajero: allTabs,
    supervisor: allTabs,
    supervisor_taquilla: allTabs,
    admin: allTabs,
    agencia: allTabs,
    cobrador: allTabs,
    grupo: allTabs,
  };

  const allowedTabs = allowedTabsByRole[role] || allowedTabsByRole.cajero;
  const isTabAllowed = allowedTabs.includes(currentTab);

  useEffect(() => {
    if (!isTabAllowed) {
      onTabChange(role === 'supervisor_taquilla' ? 'cuadre' : 'inicio');
    }
  }, [isTabAllowed, onTabChange, role]);

  const activeTab = isTabAllowed ? currentTab : role === 'supervisor_taquilla' ? 'cuadre' : 'inicio';

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {activeTab === 'cuadre' && canAccessDailyCuadre && <DailyCuadreTab />}
      {activeTab === 'inicio' && <HomeDashboard onNavigate={onTabChange} />}
      {activeTab === 'reporte' && (role === 'grupo' ? <GroupReportTab /> : <DateRangeReportTab />)}
      {activeTab === 'historial' && <AgencyCycleHistoryTab />}
      {activeTab === 'gastos' && <ExpensesTab />}
      {activeTab === 'pagos' && <PaymentsTab />}
      {activeTab === 'banco' && <BankTransfersTab />}
    </main>
  );
};
