import {
  Home,
  BarChart3,
  History,
  Receipt,
  CreditCard,
  ShieldCheck,
  LayoutDashboard,
  QrCode,
  type LucideIcon,
} from 'lucide-react';

export interface NavItemConfig {
  id: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
}

export function getNavItemsForRole(roleInput?: string): NavItemConfig[] {
  const role = (roleInput || 'cajero').toLowerCase();

  if (role === 'cobrador') {
    return [
      { id: 'escaner', label: 'Portal Cobrador', shortLabel: 'Cobrador', icon: QrCode },
    ];
  }

  if (role === 'supervisor' || role === 'admin') {
    return [
      { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home },
      { id: 'pizarra', label: 'Pizarra', shortLabel: 'Pizarra', icon: LayoutDashboard },
      { id: 'historial', label: 'Historial', shortLabel: 'Historial', icon: History },
      { id: 'pagos', label: 'Entrega Efectivo', shortLabel: 'Efectivo', icon: CreditCard },
      { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3 },
    ];
  }

  if (role === 'grupo') {
    return [
      { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3 },
      { id: 'pizarra', label: 'Pizarra', shortLabel: 'Pizarra', icon: LayoutDashboard },
      { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home },
      { id: 'pagos', label: 'Entrega Efectivo', shortLabel: 'Efectivo', icon: CreditCard },
      { id: 'banco', label: 'Banco / POS', shortLabel: 'Banco', icon: ShieldCheck },
      { id: 'gastos', label: 'Gastos', shortLabel: 'Gastos', icon: Receipt },
    ];
  }

  if (role === 'agencia') {
    return [
      { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home },
      { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3 },
      { id: 'historial', label: 'Historial', shortLabel: 'Historial', icon: History },
      { id: 'gastos', label: 'Gastos', shortLabel: 'Gastos', icon: Receipt },
      { id: 'pagos', label: 'Pago Efectivo', shortLabel: 'Efectivo', icon: CreditCard },
      { id: 'banco', label: 'Gestión Bancaria', shortLabel: 'Banco', icon: ShieldCheck },
    ];
  }

  // cajero (default)
  return [
    { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home },
    { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3 },
    { id: 'historial', label: 'Historial', shortLabel: 'Historial', icon: History },
    { id: 'gastos', label: 'Gastos', shortLabel: 'Gastos', icon: Receipt },
    { id: 'pagos', label: 'Pago Efectivo', shortLabel: 'Efectivo', icon: CreditCard },
    { id: 'banco', label: 'Gestión Bancaria / POS', shortLabel: 'Banco', icon: ShieldCheck },
  ];
}

export function getViewTitle(tab: string, roleInput?: string): string {
  const items = getNavItemsForRole(roleInput);
  const found = items.find((i) => i.id === tab);
  if (found) return found.label;
  const fallback: Record<string, string> = {
    inicio: 'Inicio',
    reporte: 'Reporte',
    historial: 'Historial',
    gastos: 'Gastos',
    pagos: 'Pago Efectivo',
    banco: 'Gestión Bancaria',
    pizarra: 'Pizarra',
    escaner: 'Portal Cobrador',
  };
  return fallback[tab] || 'Taquilla POS';
}
