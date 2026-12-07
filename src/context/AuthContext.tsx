import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { UserSession, Agency, UserRole, SystemCycle } from '../types';
import { normalizarMoneda } from '../utils/formatters';
import { clearMetricsCache } from '../utils/operationalDashboard';

interface AuthContextType {
  user: UserSession | null;
  agency: Agency | null;
  systemCycle: SystemCycle | null;
  assignedSystems: string[];
  assignedCurrencies: string[];
  isAuthenticated: boolean;
  isLoading: boolean;
  isDayClosed: boolean;
  checkDayClosedStatus: (dateStr?: string) => Promise<boolean>;
  login: (usuario: string, clave: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  refreshAgency: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const getInitialSystemCycle = (): SystemCycle | null => {
    try {
      const stored = localStorage.getItem('taquilla_web_system_cycle');
      if (stored) {
        return JSON.parse(stored);
      }
    } catch (e) {
      console.warn('Could not read cached systemCycle:', e);
    }
    return null;
  };

  const [user, setUser] = useState<UserSession | null>(null);
  const [agency, setAgency] = useState<Agency | null>(null);
  const [systemCycle, setSystemCycle] = useState<SystemCycle | null>(getInitialSystemCycle);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isDayClosed, setIsDayClosed] = useState<boolean>(false);

  // Compute active assigned systems
  const assignedSystems = React.useMemo(() => {
    if (!agency?.sistemas) return ['BETM3'];
    const list = String(agency.sistemas)
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s && !['NONE', 'NAN'].includes(s));
    return list.length > 0 ? list : ['BETM3'];
  }, [agency?.sistemas]);

  // Compute active assigned currencies
  const assignedCurrencies = React.useMemo(() => {
    if (!agency?.monedas) return ['BS'];
    const list = String(agency.monedas)
      .split(',')
      .map((m) => normalizarMoneda(m))
      .filter((m) => m && !['NONE', 'NAN'].includes(m));
    return list.length > 0 ? Array.from(new Set(list)) : ['BS'];
  }, [agency?.monedas]);

  // Fetch active working cycle from config_sistema
  const fetchSystemCycle = useCallback(async (userId?: string | number): Promise<SystemCycle> => {
    const today = new Date();
    const dayOfWeek = today.getDay(); // 0 is Sunday, 1 is Monday...
    const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
    const monday = new Date(today);
    monday.setDate(today.getDate() + diffToMonday);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    const defaultCycle: SystemCycle = {
      desde: monday.toISOString().slice(0, 10),
      hasta: sunday.toISOString().slice(0, 10),
      tipo: 'SEMANAL',
      semana: 'Actual',
    };

    try {
      let q = supabase.table('config_sistema').select('parametro, valor');
      if (userId) {
        q = q.eq('user_id', String(userId).trim());
      }
      const { data } = await q;

      const confData = data && data.length > 0 ? data : (await supabase.table('config_sistema').select('parametro, valor')).data;

      if (confData && confData.length > 0) {
        const confMap: Record<string, string> = {};
        confData.forEach((row: any) => {
          if (row.parametro) {
            confMap[String(row.parametro).trim().toLowerCase()] = String(row.valor || '').trim();
          }
        });

        const activeCycle: SystemCycle = {
          desde: confMap['fecha_desde'] || defaultCycle.desde,
          hasta: confMap['fecha_hasta'] || defaultCycle.hasta,
          tipo: (confMap['tipo_cierre']?.toUpperCase() === 'DIARIO' ? 'DIARIO' : 'SEMANAL') as 'SEMANAL' | 'DIARIO',
          semana: confMap['semana_no'] || defaultCycle.semana,
        };

        setSystemCycle(activeCycle);
        try {
          localStorage.setItem('taquilla_web_system_cycle', JSON.stringify(activeCycle));
        } catch (e) {}
        return activeCycle;
      }
    } catch (e) {
      console.warn('Could not fetch config_sistema:', e);
    }
    setSystemCycle(defaultCycle);
    try {
      localStorage.setItem('taquilla_web_system_cycle', JSON.stringify(defaultCycle));
    } catch (e) {}
    return defaultCycle;
  }, []);

  // La taquilla opera de forma continua sincronizada con el ciclo administrativo
  const checkDayClosedStatus = useCallback(async (): Promise<boolean> => {
    setIsDayClosed(false);
    return false;
  }, []);

  // Promueve a rol 'agencia' si el usuario autenticado es la credencial maestra de la agencia
  // (corrige agencias previamente importadas masivamente con rol 'cajero')
  const normalizeMasterAgencyRole = useCallback(
    (u: UserSession, ag: Agency | null): UserSession => {
      if (!u || !ag || u.rol !== 'cajero') return u;
      const masterUser = String(ag.usuario_taquilla || '').trim().toLowerCase();
      const currentUser = String(u.usuario || '').trim().toLowerCase();
      if (masterUser && currentUser && masterUser === currentUser) {
        return { ...u, rol: 'agencia' };
      }
      return u;
    },
    []
  );

  // Restore session from localStorage on mount (fully awaited before releasing loading)
  useEffect(() => {
    let isMounted = true;
    const restoreSession = async () => {
      try {
        const storedUser = localStorage.getItem('taquilla_web_user');
        const storedAgency = localStorage.getItem('taquilla_web_agency');
        let parsedUser: UserSession | null = null;
        let parsedAgency: Agency | null = null;

        if (storedAgency) {
          parsedAgency = JSON.parse(storedAgency);
          if (isMounted) setAgency(parsedAgency);
        }
        if (storedUser) {
          parsedUser = JSON.parse(storedUser);
          if (parsedUser && parsedAgency) {
            const normalized = normalizeMasterAgencyRole(parsedUser, parsedAgency);
            if (normalized !== parsedUser) {
              parsedUser = normalized;
              localStorage.setItem('taquilla_web_user', JSON.stringify(parsedUser));
            }
          }
          if (isMounted) setUser(parsedUser);
        }

        // Fetch and await systemCycle so child views have accurate date boundaries immediately
        if (parsedUser) {
          await fetchSystemCycle(parsedUser.user_id || parsedAgency?.user_id);
        } else {
          await fetchSystemCycle();
        }

        // Auto-refresh agency profile in background
        const agId = parsedAgency?.id || (parsedUser ? parsedUser.agencia_id : null);
        if (agId && isMounted) {
          supabase
            .table('agencias')
            .select('*')
            .eq('id', agId)
            .maybeSingle()
            .then(({ data }: any) => {
              if (data && isMounted) {
                setAgency(data);
                localStorage.setItem('taquilla_web_agency', JSON.stringify(data));
                setUser((prev) => {
                  if (!prev) return prev;
                  const normalized = normalizeMasterAgencyRole(prev, data);
                  if (normalized !== prev) {
                    localStorage.setItem('taquilla_web_user', JSON.stringify(normalized));
                  }
                  return normalized;
                });
              }
            })
            .catch((e: any) => console.warn('Could not auto-refresh agency on mount:', e));
        }
      } catch (err) {
        console.error('Failed to restore session:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    restoreSession();
    return () => {
      isMounted = false;
    };
  }, [fetchSystemCycle, normalizeMasterAgencyRole]);

  useEffect(() => {
    const channel = supabase
      .channel('realtime_taquilla_config_sistema')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'config_sistema' }, () => {
        fetchSystemCycle(user?.user_id || agency?.user_id);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.user_id, agency?.user_id, fetchSystemCycle]);

  const refreshAgency = async () => {
    if (!agency?.id && !user?.agencia_id) return;
    const agencyId = agency?.id || user?.agencia_id;
    try {
      const { data } = await supabase
        .table('agencias')
        .select('*')
        .eq('id', agencyId)
        .maybeSingle();

      if (data) {
        setAgency(data);
        localStorage.setItem('taquilla_web_agency', JSON.stringify(data));
      }
    } catch (e) {
      console.error('Error refreshing agency:', e);
    }
  };

  const login = async (usuarioInput: string, claveInput: string): Promise<{ success: boolean; message?: string }> => {
    const uClean = usuarioInput.trim();
    const pClean = claveInput.trim();

    if (!uClean || !pClean) {
      return { success: false, message: 'Por favor ingrese usuario y contraseña.' };
    }

    try {
      let matchedUser: UserSession | null = null;
      let matchedAgency: Agency | null = null;

      // 1. Search in taquilla_usuarios
      const { data: usersData, error: userErr } = await supabase
        .table('taquilla_usuarios')
        .select('*')
        .ilike('usuario', uClean);

      if (!userErr && usersData && usersData.length > 0) {
        for (const u of usersData) {
          if (String(u.clave || '').trim() === pClean) {
            matchedUser = {
              id: u.id,
              usuario: u.usuario,
              nombre: u.nombre_cajero || u.usuario,
              rol: (u.rol ? u.rol.toLowerCase() : 'cajero') as UserRole,
              agencia_id: u.agencia_id,
              terminal_id: u.terminal_id,
              user_id: u.user_id,
              activo: u.activo ?? true,
            };
            break;
          }
        }
      }

      // 2. Search in agencias table if not matched
      if (!matchedUser) {
        const { data: agData, error: agErr } = await supabase
          .table('agencias')
          .select('*')
          .ilike('usuario_taquilla', uClean);

        if (!agErr && agData && agData.length > 0) {
          for (const ag of agData) {
            if (String(ag.clave_taquilla || '').trim() === pClean) {
              matchedAgency = ag;
              matchedUser = {
                id: `ag_${ag.id}`,
                usuario: ag.usuario_taquilla || uClean,
                nombre: ag.nombre_agencia || uClean,
                rol: 'agencia',
                agencia_id: ag.id,
                user_id: ag.user_id,
                activo: true,
              };
              break;
            }
          }
        }
      }

      // 3. Search in cda_cobradores table if not matched
      if (!matchedUser) {
        const { data: cobData, error: cobErr } = await supabase
          .table('cda_cobradores')
          .select('*')
          .ilike('usuario', uClean);

        if (!cobErr && cobData && cobData.length > 0) {
          for (const cob of cobData) {
            if (String(cob.clave || '').trim() === pClean) {
              if (cob.activo === false) {
                return { success: false, message: 'Este cobrador se encuentra inactivo. Contacte al Administrador.' };
              }
              matchedUser = {
                id: cob.id,
                usuario: cob.usuario,
                nombre: cob.nombre || cob.usuario,
                rol: 'cobrador',
                agencia_id: 'cobrador',
                user_id: cob.user_id,
                cedula_identidad: cob.cedula_identidad,
                telefono: cob.telefono,
                activo: true,
              };
              matchedAgency = {
                id: 0,
                nombre_agencia: 'Ruta de Cobranza',
              };
              break;
            }
          }
        }
      }

      // 4. Search in grupos table (Role: 'grupo' - Intermediario / Sub-Comercializador)
      if (!matchedUser) {
        try {
          const { data: grpData, error: grpErr } = await supabase
            .table('grupos')
            .select('*')
            .or(`email_acceso.ilike.${uClean},nombre_grupo.ilike.${uClean},codigo.ilike.${uClean}`);

          if (!grpErr && grpData && grpData.length > 0) {
            for (const grp of grpData) {
              const pass = String(grp.password_acceso || grp.clave_acceso || '1234').trim();
              if (pass === pClean) {
                if (grp.activo === false) {
                  return { success: false, message: 'Este Grupo se encuentra inactivo. Contacte al Administrador.' };
                }
                matchedUser = {
                  id: `grp_${grp.id}`,
                  usuario: grp.email_acceso || grp.nombre_grupo,
                  nombre: grp.nombre_grupo,
                  rol: 'grupo' as UserRole,
                  agencia_id: `grp_${grp.id}`,
                  user_id: grp.user_id,
                  grupo_id: grp.id,
                  grupo_nombre: grp.nombre_grupo,
                  telefono: grp.telefono,
                  activo: true,
                };
                matchedAgency = {
                  id: `grp_${grp.id}`,
                  nombre_agencia: grp.nombre_grupo,
                  grupo_id: grp.id,
                  grupo_nombre: grp.nombre_grupo,
                  user_id: grp.user_id,
                  sistemas: 'TODOS',
                  monedas: grp.monedas || 'BS,USD,COP',
                };
                break;
              }
            }
          }
        } catch (_) {}
      }

      if (!matchedUser) {
        return { success: false, message: 'Usuario o clave incorrectos.' };
      }

      // Find Agency Details if not already matched
      if (!matchedAgency) {
        if (matchedUser.rol === 'cobrador') {
          matchedAgency = { id: 0, nombre_agencia: 'Ruta de Cobranza' };
        } else if (matchedUser.agencia_id) {
          const { data: agMatch } = await supabase
            .table('agencias')
            .select('*')
            .eq('id', matchedUser.agencia_id)
            .maybeSingle();

          if (agMatch) {
            matchedAgency = agMatch;
          }
        }

        // Fallback: search by name
        if (!matchedAgency && matchedUser.nombre) {
          const { data: agNameMatch } = await supabase
            .table('agencias')
            .select('*')
            .ilike('nombre_agencia', matchedUser.nombre)
            .maybeSingle();

          if (agNameMatch) {
            matchedAgency = agNameMatch;
          }
        }

        if (!matchedAgency) {
          matchedAgency = {
            id: matchedUser.agencia_id || 1,
            nombre_agencia: matchedUser.nombre || 'Agencia General',
          };
        }
      }

      matchedUser = normalizeMasterAgencyRole(matchedUser, matchedAgency);

      clearMetricsCache();
      const activeCycle = await fetchSystemCycle(matchedUser.user_id || matchedAgency.user_id);
      setSystemCycle(activeCycle);
      setUser(matchedUser);
      setAgency(matchedAgency);
      localStorage.setItem('taquilla_web_user', JSON.stringify(matchedUser));
      localStorage.setItem('taquilla_web_agency', JSON.stringify(matchedAgency));

      return { success: true };
    } catch (err: unknown) {
      console.error('Login error:', err);
      return { 
        success: false, 
        message: err instanceof Error ? err.message : 'Error inesperado al conectar con el servidor.' 
      };
    }
  };

  const logout = () => {
    clearMetricsCache();
    setUser(null);
    setAgency(null);
    setSystemCycle(null);
    localStorage.removeItem('taquilla_web_user');
    localStorage.removeItem('taquilla_web_agency');
    localStorage.removeItem('taquilla_web_system_cycle');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        agency,
        systemCycle,
        assignedSystems,
        assignedCurrencies,
        isAuthenticated: !!user,
        isLoading,
        isDayClosed,
        checkDayClosedStatus,
        login,
        logout,
        refreshAgency,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
