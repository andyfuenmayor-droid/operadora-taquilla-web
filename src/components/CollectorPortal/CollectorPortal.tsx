import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import type { DailyPayment } from '../../types';
import { formatCurrency, formatDate, formatTime, normalizarMoneda } from '../../utils/formatters';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  QrCode,
  Receipt,
  RotateCcw,
  MapPin,
  Coins,
  MessageCircle,
  KeyRound,
  HandCoins,
  Building2,
  Calendar,
  Landmark,
  Truck,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface AgencyRouteItem {
  nombre_agencia: string;
  telefono_whatsapp?: string;
  telefono?: string;
}

export const CollectorPortal: React.FC = () => {
  const { user, assignedCurrencies } = useAuth();
  const [activeTab, setActiveTab] = useState<'scan' | 'route' | 'custody'>('scan');

  // Scanner & PIN state
  const [isScanning, setIsScanning] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [verifiedTicket, setVerifiedTicket] = useState<DailyPayment | null>(null);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);
  const [loadingVerify, setLoadingVerify] = useState(false);
  const [loadingConfirm, setLoadingConfirm] = useState(false);

  // Data lists
  const [pendingCollections, setPendingCollections] = useState<DailyPayment[]>([]);
  const [collectedHistory, setCollectedHistory] = useState<DailyPayment[]>([]);
  const [assignedAgencies, setAssignedAgencies] = useState<AgencyRouteItem[]>([]);

  const html5QrCodeRef = useRef<Html5Qrcode | null>(null);
  const collectorName = user?.nombre || user?.usuario || 'Cobrador Ruta';
  const collectorId = user?.id;

  // Load collector's route agencies, pending handoffs, and collected history
  const loadCollectorData = async () => {
    try {
      // 1. Load assigned agencies from cda_cobrador_agencias or all agencias
      let agList: AgencyRouteItem[] = [];
      if (collectorId) {
        const { data: asigData } = await supabase
          .table('cda_cobrador_agencias')
          .select('nombre_agencia')
          .eq('cobrador_id', String(collectorId));

        if (asigData && asigData.length > 0) {
          const agencyNames = asigData.map((a: any) => a.nombre_agencia);
          const { data: agsDetails } = await supabase
            .table('agencias')
            .select('nombre_agencia, telefono_whatsapp, telefono')
            .in('nombre_agencia', agencyNames);

          agList = agsDetails || asigData.map((a: any) => ({ nombre_agencia: a.nombre_agencia }));
        }
      }

      if (agList.length === 0) {
        // Fallback: list all active agencies
        const { data: allAgs } = await supabase
          .table('agencias')
          .select('nombre_agencia, telefono_whatsapp, telefono')
          .limit(20);
        agList = allAgs || [];
      }
      setAssignedAgencies(agList);

      // 2. Load pending handoffs (payments of type COBRADOR or with qr_token that have not been scanned)
      const { data: pends } = await supabase
        .table('cda_pagos_diarios')
        .select('*')
        .is('fecha_escaneo_cobrador', null)
        .order('id', { ascending: false })
        .limit(50);

      // Filter for those with qr_token or metodo_pago containing cobrador/efectivo, excluding rejected
      const filteredPends = (pends || []).filter(
        (p: any) => !p.rechazado && (p.qr_token || (p.metodo_pago && p.metodo_pago.toUpperCase().includes('COBRADOR')) || (p.tipo_pago && p.tipo_pago.toUpperCase().includes('COBRADOR')))
      );
      setPendingCollections(filteredPends);

      // 3. Load collections made by this collector
      const { data: history } = await supabase
        .table('cda_pagos_diarios')
        .select('*')
        .not('fecha_escaneo_cobrador', 'is', null)
        .order('id', { ascending: false })
        .limit(100);

      setCollectedHistory(history || []);
    } catch (err) {
      console.error('Error loading collector data:', err);
    }
  };

  useEffect(() => {
    loadCollectorData();
  }, [collectorId]);

  const verifyTicketPayload = async (rawText: string) => {
    setLoadingVerify(true);
    setErrorStatus(null);
    setVerifiedTicket(null);

    try {
      const cleanToken = rawText.trim();
      let ticketToFind = cleanToken;

      if (cleanToken.includes('TK:')) {
        const match = cleanToken.match(/TK:([A-Z0-9\-_]+)/i);
        if (match && match[1]) ticketToFind = match[1];
      }

      // Query by ticket_nro, exact qr_token, or PIN matching
      const { data: directMatch } = await supabase
        .table('cda_pagos_diarios')
        .select('*')
        .or(`ticket_nro.eq.${ticketToFind},qr_token.eq.${cleanToken}`)
        .maybeSingle();

      let targetTicket = directMatch;

      // If not found directly and looks like a PIN (e.g. 6 digits), search ilike on qr_token
      if (!targetTicket && cleanToken.length >= 4) {
        const { data: pinMatch } = await supabase
          .table('cda_pagos_diarios')
          .select('*')
          .ilike('qr_token', `%${cleanToken}%`)
          .limit(1);

        if (pinMatch && pinMatch.length > 0) {
          targetTicket = pinMatch[0];
        }
      }

      if (!targetTicket) {
        setErrorStatus(`No se encontró comprobante asociado a "${cleanToken}". Verifique el código o PIN dictado.`);
        return;
      }

      setVerifiedTicket(targetTicket);
    } catch (err: unknown) {
      console.error('Error verifying ticket:', err);
      setErrorStatus(err instanceof Error ? err.message : 'Error al verificar el ticket.');
    } finally {
      setLoadingVerify(false);
    }
  };

  const startScanner = async () => {
    setErrorStatus(null);
    try {
      if (!html5QrCodeRef.current) {
        html5QrCodeRef.current = new Html5Qrcode('qr-reader-container');
      }

      await html5QrCodeRef.current.start(
        { facingMode: 'environment' },
        { fps: 15, qrbox: { width: 250, height: 250 } },
        (decodedText) => {
          stopScanner();
          verifyTicketPayload(decodedText);
        },
        () => {}
      );

      setIsScanning(true);
    } catch (err) {
      console.error('Failed to start camera:', err);
      setErrorStatus('No se pudo acceder a la cámara. Ingrese el código PIN manualmente.');
      setIsScanning(false);
    }
  };

  const stopScanner = async () => {
    if (html5QrCodeRef.current && isScanning) {
      try {
        await html5QrCodeRef.current.stop();
      } catch (err) {
        console.error('Error stopping scanner:', err);
      }
    }
    setIsScanning(false);
  };

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    verifyTicketPayload(manualCode.trim());
  };

  const handleConfirmCollection = async (ticket: DailyPayment) => {
    if (!ticket?.id) return;
    setLoadingConfirm(true);

    try {
      const now = new Date();
      const { error } = await supabase
        .table('cda_pagos_diarios')
        .update({
          fecha_escaneo_cobrador: now.toISOString(),
          cobrador_id: collectorId ? (Number(collectorId) || null) : null,
          cobrador_nombre: collectorName,
          confirmado: true,
          confirmado_supervisor: true,
        })
        .eq('id', ticket.id);

      if (error) throw error;

      confetti({
        particleCount: 50,
        spread: 70,
        origin: { y: 0.7 },
        colors: ['#00C853', '#38BDF8'],
      });

      const updated = {
        ...ticket,
        fecha_escaneo_cobrador: now.toISOString(),
        cobrador_nombre: collectorName,
      };

      setVerifiedTicket(updated);
      setCollectedHistory((prev) => [updated, ...prev]);
      setPendingCollections((prev) => prev.filter((p) => p.id !== ticket.id));
      alert('¡Cobro registrado y validado con éxito!');
    } catch (err: unknown) {
      console.error('Error confirming collection:', err);
      const errMsg = (err as any)?.message || (err instanceof Error ? err.message : 'Error al liquidar cobro.');
      alert(`Error al registrar cobro: ${errMsg}`);
    } finally {
      setLoadingConfirm(false);
    }
  };

  // Compute active custody metrics per currency (only payments not yet settled/liquidated to admin)
  const activeCustodyHistory = useMemo(() => {
    return collectedHistory.filter((h) => !h.liquidado_admin);
  }, [collectedHistory]);

  const custodyByCurrency = useMemo(() => {
    const map: Record<string, number> = {};
    const activeCurrs = (assignedCurrencies && assignedCurrencies.length > 0)
      ? assignedCurrencies
      : ['USD', 'BS', 'COP'];

    activeCurrs.forEach((c) => {
      map[normalizarMoneda(c)] = 0;
    });

    activeCustodyHistory.forEach((h) => {
      const cur = normalizarMoneda(h.moneda);
      map[cur] = (map[cur] || 0) + (Number(h.monto) || 0);
    });

    return map;
  }, [activeCustodyHistory, assignedCurrencies]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 p-5 rounded-2xl shadow-xs transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-500/30">
              <QrCode className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-[10px] uppercase font-semibold tracking-wider text-indigo-600 dark:text-indigo-400">
                Portal Móvil de Cobranza &amp; Validación
              </div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-50">
                Hola, {collectorName}
              </h2>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Validación instantánea de entregas y custodia de fondos en ruta
              </div>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
            <span>EN TURNO ACTIVO</span>
          </div>
        </div>

        {/* Sub-tabs Navigation */}
        <div className="flex items-center gap-2 mt-5 border-t border-slate-200/80 dark:border-white/10 pt-4 overflow-x-auto scrollbar-none">
          <button
            onClick={() => setActiveTab('scan')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'scan'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-zinc-800/80 text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-50'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Validar PIN / Escáner QR</span>
          </button>

          <button
            onClick={() => setActiveTab('route')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'route'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-zinc-800/80 text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-50'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Mi Ruta ({assignedAgencies.length} Agencias)</span>
          </button>

          <button
            onClick={() => setActiveTab('custody')}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'custody'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-zinc-800/80 text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-zinc-50'
            }`}
          >
            <Coins className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Fondos en Custodia ({activeCustodyHistory.length})</span>
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: SCANNER & PIN VALIDATION */}
      {/* ========================================================= */}
      {activeTab === 'scan' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Camera Box */}
            <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 flex flex-col items-center justify-center min-h-[290px] shadow-xs transition-colors">
              <div
                id="qr-reader-container"
                className="w-full max-w-[260px] h-[220px] rounded-xl overflow-hidden bg-slate-50 dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 flex items-center justify-center relative mb-4"
              >
                {!isScanning && (
                  <div className="text-center p-4">
                    <Camera className="w-10 h-10 text-slate-400 dark:text-zinc-500 mx-auto mb-2" strokeWidth={1.5} />
                    <span className="text-xs text-slate-500 dark:text-zinc-400">Cámara Inactiva</span>
                  </div>
                )}
              </div>

              <div className="w-full flex gap-3">
                {!isScanning ? (
                  <button
                    onClick={startScanner}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer"
                  >
                    <Camera className="w-4 h-4" strokeWidth={1.75} />
                    <span>Activar Cámara QR</span>
                  </button>
                ) : (
                  <button
                    onClick={stopScanner}
                    className="w-full bg-rose-600 hover:bg-rose-500 text-white font-semibold py-2.5 px-4 rounded-xl text-xs flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <CameraOff className="w-4 h-4" strokeWidth={1.75} />
                    <span>Detener Cámara</span>
                  </button>
                )}
              </div>
            </div>

            {/* Manual PIN / Ticket Input */}
            <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-5 flex flex-col justify-between shadow-xs transition-colors">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-zinc-300 mb-2 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                  <span>Validación Rápida por Código PIN (6 Dígitos)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mb-4">
                  Ingresa el código PIN de 6 dígitos que te dictó o generó la taquilla:
                </p>

                <form onSubmit={handleManualSearch} className="space-y-3">
                  <input
                    type="text"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="Ej. 482910 o TK-9382"
                    className="w-full bg-white dark:bg-zinc-950 border border-slate-200/80 dark:border-white/10 rounded-xl px-4 py-3 text-lg text-slate-900 dark:text-zinc-50 font-mono tabular-nums font-bold uppercase focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/20 transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={loadingVerify || !manualCode.trim()}
                    className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-semibold py-2.5 px-4 rounded-xl text-xs transition-all cursor-pointer disabled:opacity-50 shadow-xs"
                  >
                    {loadingVerify ? 'Verificando...' : 'Validar PIN / Ticket'}
                  </button>
                </form>
              </div>

              {errorStatus && (
                <div className="mt-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.75} />
                  <div>{errorStatus}</div>
                </div>
              )}
            </div>
          </div>

          {/* Verified Ticket Card */}
          {verifiedTicket && (
            <div className="bg-white dark:bg-zinc-900/70 border border-indigo-600/40 dark:border-indigo-500/40 rounded-2xl p-6 shadow-xs transition-colors">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/10 pb-4 mb-4">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    Comprobante Autenticado
                  </span>
                  <h3 className="text-2xl font-mono font-bold text-slate-900 dark:text-zinc-50">
                    #{verifiedTicket.ticket_nro || verifiedTicket.qr_token || verifiedTicket.id}
                  </h3>
                </div>
                <button
                  onClick={() => setVerifiedTicket(null)}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-50 transition-colors cursor-pointer"
                  title="Limpiar"
                >
                  <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Agencia</div>
                  <div className="font-semibold text-slate-900 dark:text-zinc-50 text-sm">{verifiedTicket.agencia}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Fecha y Hora</div>
                  <div className="font-mono tabular-nums text-slate-700 dark:text-zinc-300 text-sm">
                    {verifiedTicket.fecha} {verifiedTicket.hora ? formatTime(verifiedTicket.hora) : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Tipo de Entrega</div>
                  <div className="font-medium text-slate-900 dark:text-zinc-100 text-sm">{verifiedTicket.metodo_pago || 'Efectivo Ruta'}</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Monto</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-zinc-50 text-xl">
                    {formatCurrency(verifiedTicket.monto, verifiedTicket.moneda)}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">Estado:</div>
                  <div className="text-sm font-semibold mt-0.5">
                    {verifiedTicket.liquidado_admin ? (
                      <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <Landmark className="w-4 h-4" strokeWidth={1.75} />
                        <span>Entregado y liquidado a Administración</span>
                      </span>
                    ) : verifiedTicket.fecha_escaneo_cobrador ? (
                      <span className="text-slate-700 dark:text-zinc-200 flex items-center gap-1.5">
                        <Truck className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                        <span>En Custodia Activa ({verifiedTicket.cobrador_nombre || collectorName})</span>
                      </span>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                        <span>Listo para Recibir Efectivo</span>
                      </span>
                    )}
                  </div>
                </div>

                {!verifiedTicket.fecha_escaneo_cobrador && (
                  <button
                    onClick={() => handleConfirmCollection(verifiedTicket)}
                    disabled={loadingConfirm}
                    className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-5 py-2.5 rounded-xl text-xs shadow-xs transition-all cursor-pointer disabled:opacity-50"
                  >
                    {loadingConfirm ? 'Registrando...' : 'Confirmar Recepción de Efectivo'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Pending Collections in Route */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs p-5 transition-colors">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-zinc-300 flex items-center gap-2">
                <HandCoins className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Entregas en Efectivo Pendientes por Cobrar ({pendingCollections.length})</span>
              </h3>
              <button
                onClick={loadCollectorData}
                className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
              >
                Actualizar
              </button>
            </div>

            {pendingCollections.length === 0 ? (
              <div className="p-6 text-center text-slate-500 dark:text-zinc-400 text-xs bg-slate-50 dark:bg-zinc-950/60 rounded-xl border border-slate-200/80 dark:border-white/10 space-y-2">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 mx-auto" strokeWidth={1.5} />
                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-50">
                  Al día. No hay entregas pendientes de confirmación en tus agencias asignadas.
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
                  Si un supervisor genera una entrega de efectivo con PIN en taquilla, aparecerá aquí inmediatamente para que la valides.
                </p>
                {collectedHistory.length > 0 && (
                  <div className="pt-2">
                    <button
                      onClick={() => setActiveTab('custody')}
                      className="px-3.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200/80 dark:border-white/10"
                    >
                      <Receipt className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} />
                      <span>Ver historial de recaudaciones ({collectedHistory.length} registros)</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {pendingCollections.map((item) => {
                  const pinCode = item.qr_token ? item.qr_token.replace('QR-REC-', '') : item.ticket_nro;
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 transition-colors"
                    >
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-zinc-50 flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-slate-400" strokeWidth={1.5} />
                          <span>{item.agencia}</span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 mt-1 flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Calendar className="w-3 h-3" strokeWidth={1.5} />
                            {item.fecha}
                          </span>
                          <span>&bull;</span>
                          <span>PIN: <strong className="font-mono text-indigo-600 dark:text-indigo-400">{pinCode}</strong></span>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-medium">Monto a Recibir</div>
                          <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-zinc-50">
                            {formatCurrency(item.monto, item.moneda)}
                          </div>
                        </div>

                        <button
                          onClick={() => handleConfirmCollection(item)}
                          className="bg-indigo-600 hover:bg-indigo-500 text-white font-semibold px-4 py-2 rounded-xl text-xs transition-all cursor-pointer shadow-xs"
                        >
                          Recibir
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: MI RUTA DE AGENCIAS */}
      {/* ========================================================= */}
      {activeTab === 'route' && (
        <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl p-6 shadow-xs space-y-4 transition-colors">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
              <span>Directorio de Agencias en Ruta</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              Puntos de venta configurados para visitas de cobranza física:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            {assignedAgencies.length === 0 ? (
              <div className="col-span-2 text-center text-xs text-slate-500 py-6">
                No tienes agencias asignadas a tu ruta actualmente.
              </div>
            ) : (
              assignedAgencies.map((ag, idx) => {
                const phone = ag.telefono_whatsapp || ag.telefono;
                const cleanPhone = phone ? phone.replace(/[^0-9]/g, '') : '';
                const waUrl = cleanPhone ? `https://wa.me/${cleanPhone.startsWith('0') ? '58' + cleanPhone.slice(1) : cleanPhone}` : null;

                return (
                  <div
                    key={idx}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950/60 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-zinc-50 text-sm flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-slate-400" strokeWidth={1.5} />
                        <span>{ag.nombre_agencia}</span>
                      </div>
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-1 inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                        <span>Habilitada en Ruta</span>
                      </div>
                    </div>

                    {waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-500/30 text-xs font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>WhatsApp</span>
                      </a>
                    ) : (
                      <span className="text-[10px] text-slate-400 dark:text-zinc-500">Sin teléfono</span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: MIS RECAUDACIONES Y CUSTODIA */}
      {/* ========================================================= */}
      {activeTab === 'custody' && (
        <div className="space-y-6">
          {/* Custody Metrics Bar */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl shadow-xs overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-white/10">
              {Object.entries(custodyByCurrency).map(([mon, total]) => (
                <div key={mon} className="p-5 transition-colors">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs text-slate-500 dark:text-zinc-400 font-medium uppercase tracking-wider">
                      Custodia ({mon})
                    </span>
                    <Coins className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                  </div>
                  <div className="text-2xl font-bold font-mono tabular-nums tracking-tight text-slate-900 dark:text-zinc-50">
                    {formatCurrency(total, mon)}
                  </div>
                  <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-1">Recaudación en efectivo {mon}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Detailed Collected History Table */}
          <div className="bg-white dark:bg-zinc-900/70 border border-slate-200/80 dark:border-white/10 rounded-2xl overflow-hidden shadow-xs transition-colors">
            <div className="p-4 border-b border-slate-200/80 dark:border-white/10 flex justify-between items-center">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-slate-400 dark:text-zinc-400" strokeWidth={1.5} />
                <span>Historial de Recaudaciones &amp; Custodia ({collectedHistory.length})</span>
              </h3>
              <span className="text-[11px] font-semibold text-slate-700 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800 px-2.5 py-1 rounded-lg border border-slate-200/80 dark:border-white/10">
                {activeCustodyHistory.length} en custodia activa
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-white/10 bg-slate-50/80 dark:bg-zinc-950/60 text-slate-500 dark:text-zinc-400 uppercase tracking-wider text-[11px] font-semibold">
                    <th className="py-3 px-4">Ticket / PIN</th>
                    <th className="py-3 px-4">Agencia</th>
                    <th className="py-3 px-4">Fecha Taquilla</th>
                    <th className="py-3 px-4">Fecha Recepción</th>
                    <th className="py-3 px-4">Fecha de Entrega</th>
                    <th className="py-3 px-4 text-right">Monto</th>
                    <th className="py-3 px-4 text-center">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {collectedHistory.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500 dark:text-zinc-400">
                        Aún no se han registrado cobros recaudados.
                      </td>
                    </tr>
                  ) : (
                    collectedHistory.map((h) => (
                      <tr key={h.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.03] transition-colors">
                        <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-zinc-50">
                          {h.ticket_nro || (h.qr_token ? h.qr_token.replace('QR-REC-', '') : `ID-${h.id}`)}
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-zinc-300">
                          {h.agencia}
                        </td>
                        <td className="py-3 px-4 text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                          {h.fecha} {h.hora ? formatTime(h.hora) : ''}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-zinc-300 font-mono tabular-nums">
                          {h.fecha_escaneo_cobrador ? formatDate(h.fecha_escaneo_cobrador) : '-'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-zinc-300 font-mono tabular-nums">
                          {h.fecha_liquidacion_admin ? (
                            <span>{formatDate(h.fecha_liquidacion_admin)}</span>
                          ) : (
                            <span className="text-slate-500 dark:text-zinc-400 text-[11px]">En Ruta</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-zinc-50">
                          {formatCurrency(h.monto, h.moneda)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {h.liquidado_admin ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                              Entregado a Admin
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-white/10">
                              En Custodia (En Ruta)
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
