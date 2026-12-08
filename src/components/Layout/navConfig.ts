import {
  Home,
  BarChart3,
  History,
  Receipt,
  CreditCard,
  ShieldCheck,
  LayoutDashboard,
  QrCode,
  Calculator,
  type LucideIcon,
} from 'lucide-react';

export interface NavItemConfig {
  id: string;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  section?: 'cuadre' | 'operaciones';
}

export function getNavItemsForRole(roleInput?: string, showDailyCuadre = false): NavItemConfig[] {
  const role = (roleInput || 'cajero').toLowerCase();

  if (role === 'cobrador') {
    return [
      { id: 'escaner', label: 'Portal Cobrador', shortLabel: 'Cobrador', icon: QrCode, section: 'operaciones' },
    ];
  }

  if (role === 'supervisor' || role === 'admin') {
    return [
      { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home, section: 'operaciones' },
      { id: 'pizarra', label: 'Pizarra', shortLabel: 'Pizarra', icon: LayoutDashboard, section: 'operaciones' },
      { id: 'historial', label: 'Historial', shortLabel: 'Historial', icon: History, section: 'operaciones' },
      { id: 'pagos', label: 'Entrega Efectivo', shortLabel: 'Efectivo', icon: CreditCard, section: 'operaciones' },
      { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3, section: 'operaciones' },
    ];
  }

  if (role === 'grupo') {
    return [
      { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3, section: 'operaciones' },
      { id: 'pizarra', label: 'Pizarra', shortLabel: 'Pizarra', icon: LayoutDashboard, section: 'operaciones' },
      { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home, section: 'operaciones' },
      { id: 'pagos', label: 'Entrega Efectivo', shortLabel: 'Efectivo', icon: CreditCard, section: 'operaciones' },
      { id: 'banco', label: 'Banco / POS', shortLabel: 'Banco', icon: ShieldCheck, section: 'operaciones' },
      { id: 'gastos', label: 'Gastos', shortLabel: 'Gastos', icon: Receipt, section: 'operaciones' },
    ];
  }

  if (role === 'supervisor_taquilla') {
    return [
      { id: 'cuadre', label: 'Cuadre Diario', shortLabel: 'Cuadre', icon: Calculator, section: 'cuadre' },
      { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home, section: 'operaciones' },
      { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3, section: 'operaciones' },
      { id: 'historial', label: 'Historial', shortLabel: 'Historial', icon: History, section: 'operaciones' },
      { id: 'gastos', label: 'Gastos Operadora', shortLabel: 'Gastos', icon: Receipt, section: 'operaciones' },
      { id: 'pagos', label: 'Pago Efectivo', shortLabel: 'Efectivo', icon: CreditCard, section: 'operaciones' },
      { id: 'banco', label: 'Gestión Bancaria', shortLabel: 'Banco', icon: ShieldCheck, section: 'operaciones' },
    ];
  }

  if (role === 'agencia') {
    const items: NavItemConfig[] = [];
    if (showDailyCuadre) {
      items.push({ id: 'cuadre', label: 'Cuadre Diario', shortLabel: 'Cuadre', icon: Calculator, section: 'cuadre' });
    }
    items.push(
      { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home, section: 'operaciones' },
      { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3, section: 'operaciones' },
      { id: 'historial', label: 'Historial', shortLabel: 'Historial', icon: History, section: 'operaciones' },
      { id: 'gastos', label: 'Gastos', shortLabel: 'Gastos', icon: Receipt, section: 'operaciones' },
      { id: 'pagos', label: 'Pago Efectivo', shortLabel: 'Efectivo', icon: CreditCard, section: 'operaciones' },
      { id: 'banco', label: 'Gestión Bancaria', shortLabel: 'Banco', icon: ShieldCheck, section: 'operaciones' }
    );
    return items;
  }

  // cajero (default)
  return [
    { id: 'inicio', label: 'Inicio', shortLabel: 'Inicio', icon: Home, section: 'operaciones' },
    { id: 'reporte', label: 'Reporte', shortLabel: 'Reporte', icon: BarChart3, section: 'operaciones' },
    { id: 'historial', label: 'Historial', shortLabel: 'Historial', icon: History, section: 'operaciones' },
    { id: 'gastos', label: 'Gastos', shortLabel: 'Gastos', icon: Receipt, section: 'operaciones' },
    { id: 'pagos', label: 'Pago Efectivo', shortLabel: 'Efectivo', icon: CreditCard, section: 'operaciones' },
    { id: 'banco', label: 'Gestión Bancaria / POS', shortLabel: 'Banco', icon: ShieldCheck, section: 'operaciones' },
  ];
}

export function getViewTitle(tab: string, roleInput?: string, showDailyCuadre = false): string {
  const items = getNavItemsForRole(roleInput, showDailyCuadre);
  const found = items.find((i) => i.id === tab);
  if (found) return found.label;
  const fallback: Record<string, string> = {
    cuadre: 'Cuadre Diario y Caja Interna',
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
