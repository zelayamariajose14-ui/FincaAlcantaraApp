import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  FlatList,
  SafeAreaView,
  ScrollView,
  Image,
  Modal,
  Platform,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { supabase } from './supabase';
import {
  toLocalISODate,
  getWeekRange,
  getWeekDaysWithDates,
  formatShortDate,
  getTodayDayName,
} from './src/utils/dateUtils';
import {
  downloadWeeklyPdfWeb,
  printWeeklyReportWeb,
  shareWeeklyReport,
} from './src/utils/pdfReport';

const STORAGE_TARIFA_KEY = '@finca_alcantara_tarifa_libra';
const STORAGE_TARIFAS_SEMANA_KEY = '@finca_alcantara_tarifas_semanales';
const DEFAULT_TARIFA = 3.5;

const TEXTURA_PORTRAIT = require('./assets/textura_cafe.png');
const TEXTURA_WIDE = require('./assets/textura_cafe_wide.png');
const LOGO_IMG = require('./assets/logo.png');

function isMissingTableError(error) {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function formatSupabaseError(error, fallbackMsg) {
  if (!error) return fallbackMsg;
  if (error.code === '42501' || (error.message || '').toLowerCase().includes('row-level security')) {
    return 'Permiso denegado por RLS en Supabase. Ejecuta el script supabase_setup.sql para habilitar esta acción.';
  }
  if ((error.message || '').toLowerCase().includes('fetch') || (error.message || '').toLowerCase().includes('network')) {
    return 'Error de conexión con Supabase. Verifica tu internet e intenta nuevamente.';
  }
  return error.message || fallbackMsg;
}

export default function App() {
  const { width: windowWidth } = useWindowDimensions();
  const isTablet = windowWidth >= 640;
  const isDesktop = windowWidth >= 960;

  const [tab, setTab] = useState('dashboard'); // dashboard | asistencia | pesaje | planilla | registrar
  const [trabajadores, setTrabajadores] = useState([]);
  const [cargandoInicial, setCargandoInicial] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [trabajadorSeleccionado, setTrabajadorSeleccionado] = useState(null);

  // Banner de feedback no bloqueante (reemplaza Alert.alert para web y móvil)
  const [banner, setBanner] = useState(null); // { type: 'success' | 'error' | 'warning' | 'info', text: string }
  const bannerTimerRef = useRef(null);

  // Modal de confirmación multiplataforma (funciona en Web, PWA, iOS y Android)
  const [confirmState, setConfirmState] = useState({
    visible: false,
    title: '',
    message: '',
    confirmLabel: 'Confirmar',
    destructive: true,
    loading: false,
    onConfirm: null,
  });

  // Modal de perfil detallado del trabajador
  const [modalVisible, setModalVisible] = useState(false);
  const [detalleTrabajador, setDetalleTrabajador] = useState(null);
  const [historialTrabajador, setHistorialTrabajador] = useState([]);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);

  // Fechas y semana actual
  const fechaHoy = useMemo(() => toLocalISODate(new Date()), []);
  const diaHoyNombre = useMemo(() => getTodayDayName(), []);
  const diasSemanaActual = useMemo(() => getWeekDaysWithDates(0), []);
  const [fechaAsistencia, setFechaAsistencia] = useState(fechaHoy);

  // Estados de Pesaje
  const [pesoInput, setPesoInput] = useState('');
  const [cortesHoy, setCortesHoy] = useState([]);
  const [guardandoPesaje, setGuardandoPesaje] = useState(false);
  const [marcandoAsistenciaId, setMarcandoAsistenciaId] = useState(null);
  const [eliminandoId, setEliminandoId] = useState(null);

  // Tarifa editable por libra
  const [tarifa, setTarifa] = useState(DEFAULT_TARIFA);
  const [tarifasSemanales, setTarifasSemanales] = useState({});
  const [configTablaDisponible, setConfigTablaDisponible] = useState(true);
  const [modalTarifaVisible, setModalTarifaVisible] = useState(false);
  const [tarifaInput, setTarifaInput] = useState(String(DEFAULT_TARIFA));
  const [aplicarASemanaActual, setAplicarASemanaActual] = useState(false);
  const [guardandoTarifa, setGuardandoTarifa] = useState(false);

  // Estados de Asistencia del día seleccionado y Resumen de hoy
  const [registrosAsistenciaDia, setRegistrosAsistenciaDia] = useState([]);
  const [registrosHoy, setRegistrosHoy] = useState([]);

  // Estados de Planilla Semanal y filtro de semana
  const [weekOffset, setWeekOffset] = useState(0);
  const selectedWeek = useMemo(() => getWeekRange(weekOffset), [weekOffset]);
  const [planillaSemanal, setPlanillaSemanal] = useState([]);
  const [registrosSemana, setRegistrosSemana] = useState([]);
  const [cargandoPlanilla, setCargandoPlanilla] = useState(false);

  // Modal Exportar PDF
  const [modalPdfVisible, setModalPdfVisible] = useState(false);
  const [exportandoPdf, setExportandoPdf] = useState(false);

  // Estados para nuevo trabajador
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevaIdentidad, setNuevaIdentidad] = useState('');
  const [guardandoTrabajador, setGuardandoTrabajador] = useState(false);

  // Soporte PWA (botón instalar en navegador compatible)
  const [installPromptEvent, setInstallPromptEvent] = useState(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState(false);

  const showBanner = useCallback((type, text) => {
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    setBanner({ type, text });
    bannerTimerRef.current = setTimeout(() => {
      setBanner(null);
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  // Registrar soporte PWA en web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator?.standalone === true;
    setIsStandalonePwa(Boolean(standalone));

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };

    const handleAppInstalled = () => {
      setInstallPromptEvent(null);
      setIsStandalonePwa(true);
      showBanner('success', 'Aplicación instalada correctamente en tu dispositivo.');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [showBanner]);

  const handleInstallPwa = async () => {
    if (!installPromptEvent) return;
    try {
      await installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        setInstallPromptEvent(null);
      }
    } catch {
      showBanner('info', 'Usa el menú del navegador y elige "Instalar aplicación" o "Agregar a pantalla de inicio".');
    }
  };

  // Cargar tarifa global y tarifas por semana (Supabase + respaldo AsyncStorage)
  const cargarConfiguracionTarifa = useCallback(async () => {
    try {
      const localTarifaStr = await AsyncStorage.getItem(STORAGE_TARIFA_KEY);
      const localSemanasStr = await AsyncStorage.getItem(STORAGE_TARIFAS_SEMANA_KEY);
      if (localTarifaStr) {
        const parsed = parseFloat(localTarifaStr);
        if (!Number.isNaN(parsed) && parsed > 0) setTarifa(parsed);
      }
      if (localSemanasStr) {
        try {
          setTarifasSemanales(JSON.parse(localSemanasStr) || {});
        } catch {
          setTarifasSemanales({});
        }
      }

      const { data: cfgData, error: cfgErr } = await supabase
        .from('configuracion')
        .select('clave, valor_numerico')
        .eq('clave', 'tarifa_por_libra')
        .maybeSingle();

      if (cfgErr) {
        if (isMissingTableError(cfgErr)) {
          setConfigTablaDisponible(false);
        }
      } else {
        setConfigTablaDisponible(true);
        if (cfgData?.valor_numerico != null) {
          const val = Number(cfgData.valor_numerico);
          if (!Number.isNaN(val) && val > 0) {
            setTarifa(val);
            await AsyncStorage.setItem(STORAGE_TARIFA_KEY, String(val));
          }
        }
      }

      const { data: semData, error: semErr } = await supabase
        .from('tarifas_semanales')
        .select('semana_inicio, tarifa');

      if (!semErr && Array.isArray(semData)) {
        const map = {};
        semData.forEach((row) => {
          if (row.semana_inicio && row.tarifa != null) {
            map[row.semana_inicio] = Number(row.tarifa);
          }
        });
        setTarifasSemanales((prev) => {
          const merged = { ...prev, ...map };
          AsyncStorage.setItem(STORAGE_TARIFAS_SEMANA_KEY, JSON.stringify(merged)).catch(() => {});
          return merged;
        });
      }
    } catch {
      // Mantiene valor local si falla la red
    }
  }, []);

  // Cargar trabajadores
  const cargarTrabajadores = useCallback(async () => {
    const { data, error } = await supabase
      .from('trabajadores')
      .select('*')
      .order('Nombre', { ascending: true });

    if (error) {
      showBanner('error', formatSupabaseError(error, 'No se pudieron cargar los trabajadores.'));
      return [];
    }

    const list = data || [];
    setTrabajadores(list);
    setTrabajadorSeleccionado((prev) => {
      if (!list.length) return null;
      if (prev) {
        const stillExists = list.find((w) => w.id === prev.id);
        if (stillExists) return stillExists;
      }
      return list[0];
    });
    return list;
  }, [showBanner]);

  // Cargar registros del día de hoy (para dashboard)
  const cargarResumenHoy = useCallback(async () => {
    const { data, error } = await supabase
      .from('cortes_diarios')
      .select('*')
      .eq('fecha', fechaHoy);
    if (!error) {
      setRegistrosHoy(data || []);
    }
  }, [fechaHoy]);

  // Cargar asistencia de la fecha seleccionada en la pestaña Asistencia
  const cargarAsistenciaPorFecha = useCallback(async (fechaISO) => {
    const { data, error } = await supabase
      .from('cortes_diarios')
      .select('*')
      .eq('fecha', fechaISO);
    if (!error) {
      setRegistrosAsistenciaDia(data || []);
    }
  }, []);

  // Cargar entregas del trabajador seleccionado para hoy
  const cargarCortesHoy = useCallback(
    async (trabajadorId) => {
      if (!trabajadorId) {
        setCortesHoy([]);
        return;
      }
      const { data, error } = await supabase
        .from('cortes_diarios')
        .select('*')
        .eq('trabajador_id', trabajadorId)
        .eq('fecha', fechaHoy)
        .order('id', { ascending: false });
      if (!error) {
        setCortesHoy(data || []);
      }
    },
    [fechaHoy]
  );

  // Construir resumen de planilla semanal a partir de registros crudos
  const construirPlanilla = useCallback(
    (rows, listaTrabajadores) => {
      const workerMap = {};
      (listaTrabajadores || trabajadores).forEach((w) => {
        workerMap[w.id] = w;
      });

      const resumen = {};
      const detail = (rows || []).map((item) => {
        const tId = item.trabajador_id;
        const worker = workerMap[tId];
        const nombre = item.trabajadores?.Nombre || worker?.Nombre || 'Desconocido';
        const identidad =
          item.trabajadores?.['Numero de Identidad'] || worker?.['Numero de Identidad'] || '';

        if (!resumen[tId]) {
          resumen[tId] = {
            id: tId,
            nombre,
            identidad,
            totalLibras: 0,
            totalPago: 0,
            diasPresente: new Set(),
            diasAusente: new Set(),
          };
        }
        resumen[tId].totalLibras += Number(item.Libras || 0);
        resumen[tId].totalPago += Number(item.pago_estimado || 0);
        if (item.Asistencia === 'Ausente') {
          resumen[tId].diasAusente.add(item.fecha);
        } else {
          resumen[tId].diasPresente.add(item.fecha);
        }

        return {
          ...item,
          trabajadorNombre: nombre,
        };
      });

      const listaFinal = Object.values(resumen)
        .map((r) => ({
          id: r.id,
          nombre: r.nombre,
          identidad: r.identidad,
          libras: r.totalLibras,
          pago: r.totalPago,
          dias: r.diasPresente.size,
          ausencias: r.diasAusente.size,
        }))
        .sort((a, b) => b.pago - a.pago || a.nombre.localeCompare(b.nombre));

      setPlanillaSemanal(listaFinal);
      setRegistrosSemana(detail);
    },
    [trabajadores]
  );

  // Consultar planilla semanal filtrada por rango de semana
  const calcularPlanillaSemanal = useCallback(
    async (listaTrabajadoresOverride) => {
      setCargandoPlanilla(true);
      const { data, error } = await supabase
        .from('cortes_diarios')
        .select('*, trabajadores(Nombre, "Numero de Identidad")')
        .gte('fecha', selectedWeek.startISO)
        .lte('fecha', selectedWeek.endISO)
        .order('fecha', { ascending: false })
        .order('id', { ascending: false });

      setCargandoPlanilla(false);
      if (error) {
        showBanner('error', formatSupabaseError(error, 'Error al cargar la planilla semanal.'));
        return;
      }
      construirPlanilla(data || [], listaTrabajadoresOverride);
    },
    [selectedWeek.startISO, selectedWeek.endISO, construirPlanilla, showBanner]
  );

  const cargarTodo = useCallback(async () => {
    setCargandoInicial(true);
    const [lista] = await Promise.all([
      cargarTrabajadores(),
      cargarConfiguracionTarifa(),
      cargarResumenHoy(),
      cargarAsistenciaPorFecha(fechaAsistencia),
    ]);
    await calcularPlanillaSemanal(lista);
    setCargandoInicial(false);
  }, [
    cargarTrabajadores,
    cargarConfiguracionTarifa,
    cargarResumenHoy,
    cargarAsistenciaPorFecha,
    fechaAsistencia,
    calcularPlanillaSemanal,
  ]);

  useEffect(() => {
    cargarTodo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (trabajadorSeleccionado?.id) {
      cargarCortesHoy(trabajadorSeleccionado.id);
    } else {
      setCortesHoy([]);
    }
  }, [trabajadorSeleccionado, cargarCortesHoy]);

  useEffect(() => {
    cargarAsistenciaPorFecha(fechaAsistencia);
  }, [fechaAsistencia, cargarAsistenciaPorFecha]);

  useEffect(() => {
    calcularPlanillaSemanal();
  }, [weekOffset, calcularPlanillaSemanal]);

  // Historial individual del trabajador
  const cargarHistorialTrabajador = async (id) => {
    setCargandoHistorial(true);
    const { data, error } = await supabase
      .from('cortes_diarios')
      .select('*')
      .eq('trabajador_id', id)
      .order('fecha', { ascending: false })
      .order('id', { ascending: false });
    setCargandoHistorial(false);
    if (error) {
      showBanner('error', formatSupabaseError(error, 'Error al cargar historial.'));
      setHistorialTrabajador([]);
      return;
    }
    setHistorialTrabajador(data || []);
  };

  const abrirPerfilTrabajador = (trabajador) => {
    setDetalleTrabajador(trabajador);
    setModalVisible(true);
    cargarHistorialTrabajador(trabajador.id);
  };

  const abrirConfirmacion = ({ title, message, confirmLabel = 'Eliminar', destructive = true, onConfirm }) => {
    setConfirmState({
      visible: true,
      title,
      message,
      confirmLabel,
      destructive,
      loading: false,
      onConfirm,
    });
  };

  const cerrarConfirmacion = () => {
    if (confirmState.loading) return;
    setConfirmState((prev) => ({ ...prev, visible: false, onConfirm: null }));
  };

  const ejecutarConfirmacion = async () => {
    if (!confirmState.onConfirm || confirmState.loading) return;
    setConfirmState((prev) => ({ ...prev, loading: true }));
    try {
      await confirmState.onConfirm();
    } finally {
      setConfirmState((prev) => ({ ...prev, visible: false, loading: false, onConfirm: null }));
    }
  };

  // ELIMINAR UN REGISTRO INDIVIDUAL (verificado con .select() y actualización inmediata)
  const eliminarCorte = (corte) => {
    const corteId = typeof corte === 'object' ? corte.id : corte;
    if (!corteId || eliminandoId === corteId) return;

    const detalleTexto =
      typeof corte === 'object'
        ? `${corte.fecha} — ${corte.Asistencia || 'Presente'} (${Number(corte.Libras || 0).toFixed(2)} lbs)`
        : 'este registro';

    abrirConfirmacion({
      title: 'Eliminar Registro',
      message: `¿Seguro que deseas eliminar ${detalleTexto} de la base de datos?`,
      confirmLabel: 'Sí, eliminar',
      destructive: true,
      onConfirm: async () => {
        setEliminandoId(corteId);
        const { data, error } = await supabase
          .from('cortes_diarios')
          .delete()
          .eq('id', corteId)
          .select('id');
        setEliminandoId(null);

        if (error) {
          showBanner('error', formatSupabaseError(error, 'No se pudo eliminar el registro.'));
          return;
        }

        if (!data || data.length === 0) {
          showBanner(
            'warning',
            'Supabase no eliminó ninguna fila. Verifica la política RLS de DELETE en cortes_diarios.'
          );
          await Promise.all([
            detalleTrabajador ? cargarHistorialTrabajador(detalleTrabajador.id) : Promise.resolve(),
            trabajadorSeleccionado ? cargarCortesHoy(trabajadorSeleccionado.id) : Promise.resolve(),
            cargarResumenHoy(),
            cargarAsistenciaPorFecha(fechaAsistencia),
            calcularPlanillaSemanal(),
          ]);
          return;
        }

        // Actualización inmediata del estado local
        setHistorialTrabajador((prev) => prev.filter((item) => item.id !== corteId));
        setCortesHoy((prev) => prev.filter((item) => item.id !== corteId));
        setRegistrosHoy((prev) => prev.filter((item) => item.id !== corteId));
        setRegistrosAsistenciaDia((prev) => prev.filter((item) => item.id !== corteId));

        const nextSemanaRows = registrosSemana.filter((item) => item.id !== corteId);
        construirPlanilla(nextSemanaRows);

        showBanner('success', 'Registro eliminado correctamente.');
        // Sincronizar en segundo plano para garantizar consistencia exacta
        Promise.all([cargarResumenHoy(), cargarAsistenciaPorFecha(fechaAsistencia), calcularPlanillaSemanal()]);
      },
    });
  };

  // ELIMINAR UN TRABAJADOR COMPLETO (con verificación de borrado en cascada y limpieza de estado)
  const eliminarTrabajador = (trabajadorId, nombreTrabajador) => {
    if (!trabajadorId) return;

    abrirConfirmacion({
      title: 'Eliminar Trabajador',
      message: `¿Deseas eliminar a ${nombreTrabajador} y todo su historial de asistencia y pesajes? Esta acción no se puede deshacer.`,
      confirmLabel: 'Eliminar Trabajador',
      destructive: true,
      onConfirm: async () => {
        setEliminandoId(`worker-${trabajadorId}`);

        // 1. Borrar cortes asociados primero
        const { error: cortesError } = await supabase
          .from('cortes_diarios')
          .delete()
          .eq('trabajador_id', trabajadorId);

        if (cortesError) {
          setEliminandoId(null);
          showBanner(
            'error',
            formatSupabaseError(cortesError, 'Error al eliminar los registros asociados del trabajador.')
          );
          return;
        }

        // 2. Borrar trabajador y verificar fila eliminada
        const { data: deletedWorkers, error: workerError } = await supabase
          .from('trabajadores')
          .delete()
          .eq('id', trabajadorId)
          .select('id');

        setEliminandoId(null);

        if (workerError) {
          showBanner('error', formatSupabaseError(workerError, 'No se pudo eliminar al trabajador.'));
          return;
        }

        if (!deletedWorkers || deletedWorkers.length === 0) {
          showBanner(
            'warning',
            'Supabase no eliminó al trabajador (0 filas afectadas). Revisa la política RLS de DELETE en trabajadores.'
          );
          return;
        }

        // 3. Actualizar estados y contadores al instante
        const restantes = trabajadores.filter((w) => w.id !== trabajadorId);
        setTrabajadores(restantes);
        setModalVisible(false);
        setDetalleTrabajador(null);
        setHistorialTrabajador([]);

        if (trabajadorSeleccionado?.id === trabajadorId) {
          const siguiente = restantes[0] || null;
          setTrabajadorSeleccionado(siguiente);
          if (!siguiente) setCortesHoy([]);
        }

        setRegistrosHoy((prev) => prev.filter((r) => r.trabajador_id !== trabajadorId));
        setRegistrosAsistenciaDia((prev) => prev.filter((r) => r.trabajador_id !== trabajadorId));
        const nextSemanaRows = registrosSemana.filter((r) => r.trabajador_id !== trabajadorId);
        construirPlanilla(nextSemanaRows, restantes);

        showBanner('success', `${nombreTrabajador} y su historial fueron eliminados.`);
        Promise.all([cargarTrabajadores(), cargarResumenHoy(), calcularPlanillaSemanal(restantes)]);
      },
    });
  };

  // Registrar nuevo trabajador
  const registrarTrabajador = async () => {
    if (guardandoTrabajador) return;
    const nombreLimpio = nuevoNombre.trim();
    const idLimpio = nuevaIdentidad.trim();
    if (!nombreLimpio || !idLimpio) {
      showBanner('warning', 'Completa el nombre y el número de identidad.');
      return;
    }

    const duplicado = trabajadores.find(
      (w) => (w['Numero de Identidad'] || '').trim().toLowerCase() === idLimpio.toLowerCase()
    );
    if (duplicado) {
      showBanner('warning', `Ya existe un trabajador con identidad ${idLimpio} (${duplicado.Nombre}).`);
      return;
    }

    setGuardandoTrabajador(true);
    const { data, error } = await supabase
      .from('trabajadores')
      .insert([{ Nombre: nombreLimpio, 'Numero de Identidad': idLimpio }])
      .select('*');
    setGuardandoTrabajador(false);

    if (error) {
      showBanner('error', formatSupabaseError(error, 'Error al registrar trabajador.'));
      return;
    }

    setNuevoNombre('');
    setNuevaIdentidad('');
    const nuevo = data?.[0];
    if (nuevo) {
      setTrabajadores((prev) => [...prev, nuevo].sort((a, b) => a.Nombre.localeCompare(b.Nombre)));
      if (!trabajadorSeleccionado) setTrabajadorSeleccionado(nuevo);
    } else {
      await cargarTrabajadores();
    }
    showBanner('success', `Trabajador "${nombreLimpio}" registrado correctamente.`);
    setTab('asistencia');
  };

  // Marcar Asistencia (evita duplicados y permite corregir Presente <-> Ausente si solo hay marca de asistencia)
  const registrarAsistencia = async (trabajador, estado) => {
    if (marcandoAsistenciaId === trabajador.id) return;
    setMarcandoAsistenciaId(trabajador.id);

    try {
      const registrosDelTrabajador = registrosAsistenciaDia.filter(
        (r) => r.trabajador_id === trabajador.id
      );
      const tienePesajes = registrosDelTrabajador.some((r) => Number(r.Libras || 0) > 0);
      const filaAsistencia = registrosDelTrabajador.find((r) => Number(r.Libras || 0) === 0);

      if (tienePesajes) {
        if (estado === 'Presente') {
          showBanner('info', `${trabajador.Nombre} ya figura Presente ese día con pesajes registrados.`);
        } else {
          showBanner(
            'warning',
            `${trabajador.Nombre} ya tiene pesajes registrados en ${fechaAsistencia}. Elimina los pesajes desde su perfil si deseas marcarlo Ausente.`
          );
        }
        return;
      }

      if (filaAsistencia) {
        if (filaAsistencia.Asistencia === estado) {
          showBanner('info', `${trabajador.Nombre} ya está marcado como ${estado} el ${fechaAsistencia}.`);
          return;
        }
        const { data: updated, error: updError } = await supabase
          .from('cortes_diarios')
          .update({ Asistencia: estado })
          .eq('id', filaAsistencia.id)
          .select('*');

        if (updError) {
          showBanner('error', formatSupabaseError(updError, 'No se pudo actualizar la asistencia.'));
          return;
        }
        if (!updated || updated.length === 0) {
          showBanner(
            'warning',
            'Supabase no actualizó la asistencia. Verifica la política RLS de UPDATE en cortes_diarios.'
          );
          return;
        }

        showBanner('success', `Asistencia de ${trabajador.Nombre} actualizada a ${estado}.`);
      } else {
        const { error: insError } = await supabase.from('cortes_diarios').insert([
          {
            trabajador_id: trabajador.id,
            fecha: fechaAsistencia,
            Asistencia: estado,
            Libras: 0,
            pago_estimado: 0,
          },
        ]);

        if (insError) {
          showBanner('error', formatSupabaseError(insError, 'No se pudo registrar la asistencia.'));
          return;
        }
        showBanner('success', `${trabajador.Nombre} marcado como ${estado} (${fechaAsistencia}).`);
      }

      await Promise.all([
        cargarAsistenciaPorFecha(fechaAsistencia),
        cargarResumenHoy(),
        calcularPlanillaSemanal(),
      ]);
    } finally {
      setMarcandoAsistenciaId(null);
    }
  };

  // Guardar Pesaje
  const guardarPesaje = async () => {
    if (guardandoPesaje) return;
    if (!trabajadorSeleccionado) {
      showBanner('warning', 'Selecciona un trabajador primero.');
      return;
    }

    const librasVal = parseFloat(pesoInput.replace(',', '.'));
    if (Number.isNaN(librasVal) || librasVal <= 0) {
      showBanner('warning', 'Ingresa una cantidad de libras válida mayor que 0.');
      return;
    }

    const pagoEstimado = Number((librasVal * tarifa).toFixed(2));
    setGuardandoPesaje(true);

    const { error } = await supabase.from('cortes_diarios').insert([
      {
        trabajador_id: trabajadorSeleccionado.id,
        fecha: fechaHoy,
        Libras: librasVal,
        Asistencia: 'Presente',
        pago_estimado: pagoEstimado,
      },
    ]);

    setGuardandoPesaje(false);

    if (error) {
      showBanner('error', formatSupabaseError(error, 'Error al guardar el pesaje.'));
      return;
    }

    setPesoInput('');
    showBanner(
      'success',
      `Pesaje de ${librasVal.toFixed(2)} lbs (L. ${pagoEstimado.toFixed(2)}) registrado para ${trabajadorSeleccionado.Nombre}.`
    );
    await Promise.all([
      cargarCortesHoy(trabajadorSeleccionado.id),
      cargarResumenHoy(),
      cargarAsistenciaPorFecha(fechaAsistencia),
      calcularPlanillaSemanal(),
    ]);
  };

  // Abrir modal para editar tarifa por libra
  const abrirEditorTarifa = () => {
    const tarifaActualVista =
      tab === 'planilla' && tarifasSemanales[selectedWeek.startISO] != null
        ? tarifasSemanales[selectedWeek.startISO]
        : tarifa;
    setTarifaInput(String(tarifaActualVista));
    setAplicarASemanaActual(tab === 'planilla');
    setModalTarifaVisible(true);
  };

  // Guardar tarifa editable en Supabase (+ recálculo opcional de la semana seleccionada)
  const guardarNuevaTarifa = async () => {
    if (guardandoTarifa) return;
    const nuevaTarifa = parseFloat(tarifaInput.replace(',', '.'));
    if (Number.isNaN(nuevaTarifa) || nuevaTarifa <= 0) {
      showBanner('warning', 'Ingresa un monto válido en Lempiras mayor que 0.');
      return;
    }

    const tarifaRedondeada = Number(nuevaTarifa.toFixed(2));
    setGuardandoTarifa(true);

    try {
      // 1. Guardar tarifa global en estado + AsyncStorage + Supabase
      setTarifa(tarifaRedondeada);
      await AsyncStorage.setItem(STORAGE_TARIFA_KEY, String(tarifaRedondeada));

      let syncedCloud = true;
      const { error: cfgErr } = await supabase.from('configuracion').upsert(
        {
          clave: 'tarifa_por_libra',
          valor_numerico: tarifaRedondeada,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'clave' }
      );

      if (cfgErr) {
        syncedCloud = false;
        if (isMissingTableError(cfgErr)) {
          setConfigTablaDisponible(false);
        }
      } else {
        setConfigTablaDisponible(true);
      }

      // 2. Si el usuario eligió aplicar a la semana seleccionada, guardar tarifa semanal y recalcular
      if (aplicarASemanaActual) {
        const nextMap = { ...tarifasSemanales, [selectedWeek.startISO]: tarifaRedondeada };
        setTarifasSemanales(nextMap);
        await AsyncStorage.setItem(STORAGE_TARIFAS_SEMANA_KEY, JSON.stringify(nextMap));

        await supabase.from('tarifas_semanales').upsert(
          {
            semana_inicio: selectedWeek.startISO,
            tarifa: tarifaRedondeada,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'semana_inicio' }
        );

        // Recalcular cada registro con Libras > 0 de la semana seleccionada
        const { data: weekRows, error: fetchErr } = await supabase
          .from('cortes_diarios')
          .select('id, Libras')
          .gte('fecha', selectedWeek.startISO)
          .lte('fecha', selectedWeek.endISO)
          .gt('Libras', 0);

        if (!fetchErr && Array.isArray(weekRows) && weekRows.length > 0) {
          await Promise.all(
            weekRows.map((row) =>
              supabase
                .from('cortes_diarios')
                .update({ pago_estimado: Number((Number(row.Libras) * tarifaRedondeada).toFixed(2)) })
                .eq('id', row.id)
            )
          );
        }
      }

      setModalTarifaVisible(false);
      await Promise.all([
        calcularPlanillaSemanal(),
        cargarResumenHoy(),
        trabajadorSeleccionado ? cargarCortesHoy(trabajadorSeleccionado.id) : Promise.resolve(),
      ]);

      if (!syncedCloud) {
        showBanner(
          'info',
          `Tarifa actualizada a L. ${tarifaRedondeada.toFixed(2)} localmente. Ejecuta supabase_setup.sql para sincronizarla entre dispositivos.`
        );
      } else {
        showBanner(
          'success',
          aplicarASemanaActual
            ? `Tarifa actualizada a L. ${tarifaRedondeada.toFixed(2)} y planilla de la semana recalculada.`
            : `Nueva tarifa de L. ${tarifaRedondeada.toFixed(2)} guardada para próximos pesajes.`
        );
      }
    } finally {
      setGuardandoTarifa(false);
    }
  };

  // Datos preparados para exportación PDF
  const tarifaSemanaActiva = tarifasSemanales[selectedWeek.startISO] ?? tarifa;
  const pdfReportPayload = useMemo(() => {
    const now = new Date();
    const generatedAt = `${toLocalISODate(now)} ${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;
    return {
      weekLabel: selectedWeek.label,
      startISO: selectedWeek.startISO,
      endISO: selectedWeek.endISO,
      tarifaSemana: tarifaSemanaActiva,
      planillaRows: planillaSemanal,
      dailyRecords: registrosSemana,
      generatedAt,
    };
  }, [selectedWeek, tarifaSemanaActiva, planillaSemanal, registrosSemana]);

  const handleDescargarPdf = () => {
    setExportandoPdf(true);
    try {
      const filename = downloadWeeklyPdfWeb(pdfReportPayload);
      if (filename) {
        showBanner('success', `PDF descargado: ${filename}`);
      }
    } catch (err) {
      showBanner('error', err?.message || 'No se pudo generar el PDF.');
    } finally {
      setExportandoPdf(false);
    }
  };

  const handleImprimirPdf = () => {
    try {
      printWeeklyReportWeb(pdfReportPayload);
    } catch (err) {
      showBanner('error', err?.message || 'No se pudo abrir la vista de impresión.');
    }
  };

  const handleCompartirReporte = async () => {
    setExportandoPdf(true);
    try {
      const result = await shareWeeklyReport(pdfReportPayload);
      if (result === 'downloaded-fallback') {
        showBanner('success', 'PDF descargado (listo para enviarlo por WhatsApp o correo).');
      } else if (result === 'shared-file' || result === 'shared-text') {
        showBanner('success', 'Reporte compartido.');
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        showBanner('error', err?.message || 'No se pudo compartir el reporte.');
      }
    } finally {
      setExportandoPdf(false);
    }
  };

  // Derivados y totales
  const trabajadoresFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return trabajadores;
    return trabajadores.filter(
      (t) =>
        (t.Nombre || '').toLowerCase().includes(q) ||
        (t['Numero de Identidad'] || '').toLowerCase().includes(q)
    );
  }, [trabajadores, busqueda]);

  const estadoPorTrabajadorEnFecha = useMemo(() => {
    const map = {};
    registrosAsistenciaDia.forEach((r) => {
      if (!map[r.trabajador_id]) {
        map[r.trabajador_id] = { estado: r.Asistencia || 'Presente', libras: 0 };
      }
      map[r.trabajador_id].libras += Number(r.Libras || 0);
      if (Number(r.Libras || 0) > 0 || r.Asistencia === 'Presente') {
        map[r.trabajador_id].estado = 'Presente';
      }
    });
    return map;
  }, [registrosAsistenciaDia]);

  const resumenHoyMetrics = useMemo(() => {
    const presentes = new Set();
    let librasHoy = 0;
    let pagoHoy = 0;
    registrosHoy.forEach((r) => {
      librasHoy += Number(r.Libras || 0);
      pagoHoy += Number(r.pago_estimado || 0);
      if (r.Asistencia === 'Presente' || Number(r.Libras || 0) > 0) {
        presentes.add(r.trabajador_id);
      }
    });
    return { presentesCount: presentes.size, librasHoy, pagoHoy };
  }, [registrosHoy]);

  const resumenSemanaMetrics = useMemo(() => {
    return planillaSemanal.reduce(
      (acc, item) => ({
        libras: acc.libras + Number(item.libras || 0),
        pago: acc.pago + Number(item.pago || 0),
        dias: acc.dias + Number(item.dias || 0),
      }),
      { libras: 0, pago: 0, dias: 0 }
    );
  }, [planillaSemanal]);

  const cortesPesajeHoy = useMemo(
    () => cortesHoy.filter((c) => Number(c.Libras || 0) > 0),
    [cortesHoy]
  );

  const totalPesajeHoyTrabajador = useMemo(
    () =>
      cortesPesajeHoy.reduce(
        (acc, c) => ({
          libras: acc.libras + Number(c.Libras || 0),
          pago: acc.pago + Number(c.pago_estimado || 0),
        }),
        { libras: 0, pago: 0 }
      ),
    [cortesPesajeHoy]
  );

  const previewLibras = parseFloat(pesoInput.replace(',', '.'));
  const previewPago = !Number.isNaN(previewLibras) && previewLibras > 0 ? previewLibras * tarifa : 0;

  const headerHeight = isDesktop ? 114 : isTablet ? 102 : 90;
  const headerTextureSource = windowWidth > 700 ? TEXTURA_WIDE : TEXTURA_PORTRAIT;

  const bannerColors = {
    success: { bg: '#e6f4ea', border: '#2b8a3e', text: '#1e662d' },
    error: { bg: '#fce8e6', border: '#c92a2a', text: '#9e1c1c' },
    warning: { bg: '#fff4e5', border: '#d97706', text: '#92400e' },
    info: { bg: '#eef6ff', border: '#2563eb', text: '#1e40af' },
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />

      {/* ENCABEZADO RESPONSIVE CON TEXTURA DE CAFÉ */}
      <View style={[styles.headerWrapper, { height: headerHeight }]}>
        <Image
          source={headerTextureSource}
          resizeMode="cover"
          style={styles.headerBgImage}
        />
        <View style={styles.headerScrim} />
        <View style={[styles.headerInner, isDesktop && styles.desktopConstrain]}>
          <View style={styles.headerLeft}>
            <View style={styles.logoBadge}>
              <Image source={LOGO_IMG} resizeMode="cover" style={styles.logoImage} />
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text style={[styles.headerTitle, isTablet && { fontSize: 21 }]}>
                Finca Alcántara
              </Text>
              <Text style={[styles.headerSubtitle, isTablet && { fontSize: 12.5 }]}>
                Hoy: {formatShortDate(fechaHoy)} ({diaHoyNombre})
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            {Platform.OS === 'web' && installPromptEvent && !isStandalonePwa && (
              <TouchableOpacity style={styles.btnInstallHeader} onPress={handleInstallPwa}>
                <Text style={styles.btnInstallHeaderText}>Instalar App</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.btnRefreshHeader} onPress={cargarTodo}>
              <Text style={styles.btnRefreshHeaderText}>↻</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* MENÚ DE NAVEGACIÓN */}
      <View style={styles.navOuter}>
        <View style={[styles.nav, isDesktop && styles.desktopConstrain]}>
          {[
            { key: 'dashboard', label: 'Inicio' },
            { key: 'asistencia', label: 'Asistencia' },
            { key: 'pesaje', label: 'Pesaje' },
            { key: 'planilla', label: 'Planilla' },
            { key: 'registrar', label: '+ Nuevo' },
          ].map((item) => (
            <TouchableOpacity
              key={item.key}
              style={[styles.navBtn, tab === item.key && styles.navBtnActive]}
              onPress={() => setTab(item.key)}
            >
              <Text style={[styles.navText, tab === item.key && styles.navTextActive, isTablet && { fontSize: 13 }]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* CONTENEDOR PRINCIPAL CENTRADO EN PANTALLAS ANCHAS */}
      <View style={[styles.mainShell, isDesktop && styles.desktopConstrain]}>
        {/* BANNER DE FEEDBACK NO BLOQUEANTE */}
        {banner && (
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => setBanner(null)}
            style={[
              styles.bannerBox,
              {
                backgroundColor: bannerColors[banner.type]?.bg || '#eef6ff',
                borderColor: bannerColors[banner.type]?.border || '#2563eb',
              },
            ]}
          >
            <Text style={[styles.bannerText, { color: bannerColors[banner.type]?.text || '#1e40af' }]}>
              {banner.text}
            </Text>
            <Text style={[styles.bannerClose, { color: bannerColors[banner.type]?.text || '#1e40af' }]}>✕</Text>
          </TouchableOpacity>
        )}

        {cargandoInicial && (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color="#5c3a21" />
            <Text style={styles.loadingText}>Sincronizando datos con Supabase...</Text>
          </View>
        )}

        {/* VISTA 1: DASHBOARD */}
        {tab === 'dashboard' && (
          <ScrollView style={styles.content} contentContainerStyle={styles.scrollPad}>
            <Text style={styles.sectionTitle}>Resumen General de la Finca</Text>

            <View style={[styles.kpiGrid, isTablet && styles.kpiGridWide]}>
              <View style={[styles.cardDashboard, isTablet && styles.kpiCardHalf]}>
                <Text style={styles.dashLabel}>Trabajadores Registrados</Text>
                <Text style={styles.dashValue}>{trabajadores.length}</Text>
                <Text style={styles.dashHint}>Asistencia hoy: {resumenHoyMetrics.presentesCount} presentes</Text>
              </View>

              <View style={[styles.cardDashboard, styles.cardRateAccent, isTablet && styles.kpiCardHalf]}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.dashLabel}>Tarifa Actual por Libra</Text>
                    <Text style={styles.dashValue}>L. {tarifa.toFixed(2)}</Text>
                  </View>
                  <TouchableOpacity style={styles.btnEditRate} onPress={abrirEditorTarifa}>
                    <Text style={styles.btnEditRateText}>Editar Tarifa</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.dashHint}>
                  {configTablaDisponible
                    ? 'Sincronizada en Supabase'
                    : 'Guardado local (ejecuta supabase_setup.sql para nube)'}
                </Text>
              </View>

              <View style={[styles.cardDashboard, isTablet && styles.kpiCardHalf]}>
                <Text style={styles.dashLabel}>Cortado Hoy ({formatShortDate(fechaHoy)})</Text>
                <Text style={[styles.dashValue, { color: '#2b8a3e' }]}>
                  {resumenHoyMetrics.librasHoy.toFixed(2)} Lbs
                </Text>
                <Text style={styles.dashHint}>
                  Estimado hoy: L. {resumenHoyMetrics.pagoHoy.toFixed(2)}
                </Text>
              </View>

              <View style={[styles.cardDashboard, { borderLeftColor: '#c92a2a' }, isTablet && styles.kpiCardHalf]}>
                <Text style={styles.dashLabel}>Acumulado Semana Actual</Text>
                <Text style={[styles.dashValue, { color: '#c92a2a' }]}>
                  L. {resumenSemanaMetrics.pago.toFixed(2)}
                </Text>
                <Text style={styles.dashHint}>
                  {resumenSemanaMetrics.libras.toFixed(2)} Lbs en {resumenSemanaMetrics.dias} asistencias
                </Text>
              </View>
            </View>

            {/* Accesos rápidos diarios */}
            <Text style={[styles.sectionTitle, { marginTop: 8 }]}>Accesos Rápidos</Text>
            <View style={styles.quickActionsRow}>
              <TouchableOpacity style={styles.quickBtn} onPress={() => setTab('asistencia')}>
                <Text style={styles.quickBtnTitle}>Pasar Lista</Text>
                <Text style={styles.quickBtnSub}>Asistencia diaria</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.quickBtn} onPress={() => setTab('pesaje')}>
                <Text style={styles.quickBtnTitle}>Anotar Pesaje</Text>
                <Text style={styles.quickBtnSub}>Registrar libras</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.quickBtn}
                onPress={() => {
                  setTab('planilla');
                  setModalPdfVisible(true);
                }}
              >
                <Text style={styles.quickBtnTitle}>Reporte PDF</Text>
                <Text style={styles.quickBtnSub}>Exportar semana</Text>
              </TouchableOpacity>
            </View>

            {Platform.OS === 'web' && !isStandalonePwa && (
              <View style={styles.pwaCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pwaTitle}>Instala Finca Alcántara en tu teléfono o PC</Text>
                  <Text style={styles.pwaText}>
                    {installPromptEvent
                      ? 'Instálala como aplicación nativa para abrirla directo desde tu pantalla de inicio.'
                      : 'En Safari (iPhone): toca Compartir y "Agregar a pantalla de inicio". En Chrome/Edge: menú ⋮ → "Instalar aplicación".'}
                  </Text>
                </View>
                {installPromptEvent && (
                  <TouchableOpacity style={styles.btnSaveSmall} onPress={handleInstallPwa}>
                    <Text style={styles.btnSaveSmallText}>Instalar</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </ScrollView>
        )}

        {/* VISTA 2: ASISTENCIA */}
        {tab === 'asistencia' && (
          <View style={styles.content}>
            <Text style={styles.sectionTitle}>
              Pase de Lista (Toca el nombre para ver perfil e historial)
            </Text>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.diasContainer}>
              {diasSemanaActual.map((d) => {
                const activo = fechaAsistencia === d.fechaISO;
                return (
                  <TouchableOpacity
                    key={d.fechaISO}
                    style={[styles.diaChip, activo && styles.diaChipActive]}
                    onPress={() => setFechaAsistencia(d.fechaISO)}
                  >
                    <Text style={[styles.diaChipText, activo && styles.diaChipTextActive]}>
                      {d.nombre} ({d.corta}){d.esHoy ? ' • Hoy' : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TextInput
              style={styles.buscador}
              placeholder="Buscar por nombre o identidad..."
              placeholderTextColor="#8c7355"
              value={busqueda}
              onChangeText={setBusqueda}
            />

            <FlatList
              data={trabajadoresFiltrados}
              keyExtractor={(item) => item.id.toString()}
              contentContainerStyle={{ paddingBottom: 24 }}
              ListEmptyComponent={
                <Text style={styles.emptyText}>
                  No hay trabajadores que coincidan con tu búsqueda.
                </Text>
              }
              renderItem={({ item }) => {
                const infoDia = estadoPorTrabajadorEnFecha[item.id];
                const ocupado = marcandoAsistenciaId === item.id;

                return (
                  <View style={styles.card}>
                    <TouchableOpacity
                      style={styles.workerInfoTouchable}
                      onPress={() => abrirPerfilTrabajador(item)}
                    >
                      <Text style={styles.workerName}>{item.Nombre}</Text>
                      <Text style={styles.workerId}>ID: {item['Numero de Identidad']}</Text>
                      {infoDia ? (
                        <Text
                          style={[
                            styles.statusBadgeText,
                            infoDia.estado === 'Ausente' ? { color: '#c92a2a' } : { color: '#2b8a3e' },
                          ]}
                        >
                          {infoDia.estado}
                          {infoDia.libras > 0 ? ` • ${infoDia.libras.toFixed(2)} lbs` : ''}
                        </Text>
                      ) : (
                        <Text style={styles.statusPendingText}>Sin marcar en esta fecha</Text>
                      )}
                    </TouchableOpacity>

                    <View style={styles.attendanceBtnGroup}>
                      <TouchableOpacity
                        disabled={ocupado}
                        style={[
                          styles.btnPresente,
                          infoDia?.estado === 'Presente' && styles.btnPresenteActive,
                          ocupado && styles.btnDisabled,
                        ]}
                        onPress={() => registrarAsistencia(item, 'Presente')}
                      >
                        <Text
                          style={[
                            styles.btnTextPresente,
                            infoDia?.estado === 'Presente' && { color: '#ffffff' },
                          ]}
                        >
                          Presente
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={ocupado}
                        style={[
                          styles.btnAusente,
                          infoDia?.estado === 'Ausente' && styles.btnAusenteActive,
                          ocupado && styles.btnDisabled,
                        ]}
                        onPress={() => registrarAsistencia(item, 'Ausente')}
                      >
                        <Text
                          style={[
                            styles.btnTextAusente,
                            infoDia?.estado === 'Ausente' && { color: '#ffffff' },
                          ]}
                        >
                          Ausente
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              }}
            />
          </View>
        )}

        {/* VISTA 3: PESAJE */}
        {tab === 'pesaje' && (
          <ScrollView style={styles.content} contentContainerStyle={styles.scrollPad}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Registro de Pesos</Text>
              <TouchableOpacity style={styles.ratePill} onPress={abrirEditorTarifa}>
                <Text style={styles.ratePillText}>Tarifa: L. {tarifa.toFixed(2)}/lb ✎</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Seleccionar Trabajador:</Text>
            {trabajadores.length === 0 ? (
              <Text style={styles.emptyText}>Registra primero un trabajador en la pestaña "+ Nuevo".</Text>
            ) : (
              <View style={styles.pickerContainer}>
                {trabajadores.map((w) => {
                  const selected = trabajadorSeleccionado?.id === w.id;
                  return (
                    <TouchableOpacity
                      key={w.id}
                      style={[styles.workerChip, selected && styles.workerChipActive]}
                      onPress={() => setTrabajadorSeleccionado(w)}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                        {w.Nombre}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <Text style={styles.label}>Libras Cortadas:</Text>
            <TextInput
              style={styles.input}
              placeholder="0.00"
              placeholderTextColor="#a3907c"
              value={pesoInput}
              onChangeText={setPesoInput}
              keyboardType="decimal-pad"
            />
            {previewPago > 0 && (
              <Text style={styles.previewCalcText}>
                Pago estimado: L. {previewPago.toFixed(2)} ({previewLibras.toFixed(2)} lbs × L.{' '}
                {tarifa.toFixed(2)})
              </Text>
            )}

            <TouchableOpacity
              disabled={guardandoPesaje || !trabajadorSeleccionado}
              style={[styles.btnSave, (guardandoPesaje || !trabajadorSeleccionado) && styles.btnDisabled]}
              onPress={guardarPesaje}
            >
              <Text style={styles.btnSaveText}>
                {guardandoPesaje ? 'Guardando...' : 'Anotar Pesaje'}
              </Text>
            </TouchableOpacity>

            <View style={[styles.rowBetween, { marginTop: 22, marginBottom: 8 }]}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                Entregas de Hoy ({trabajadorSeleccionado?.Nombre || '—'})
              </Text>
              {cortesPesajeHoy.length > 0 && (
                <Text style={styles.todaySubtotalBadge}>
                  {totalPesajeHoyTrabajador.libras.toFixed(2)} Lbs · L.{' '}
                  {totalPesajeHoyTrabajador.pago.toFixed(2)}
                </Text>
              )}
            </View>

            {cortesPesajeHoy.length === 0 ? (
              <Text style={styles.emptyText}>Sin pesajes registrados hoy para este trabajador.</Text>
            ) : (
              cortesPesajeHoy.map((p) => (
                <View key={p.id} style={styles.historyRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.historyText}>Corte registrado ({p.fecha})</Text>
                    <Text style={styles.historyWeight}>
                      {Number(p.Libras || 0).toFixed(2)} Lbs — L. {Number(p.pago_estimado || 0).toFixed(2)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    disabled={eliminandoId === p.id}
                    style={styles.btnRowDelete}
                    onPress={() => eliminarCorte(p)}
                  >
                    <Text style={styles.btnRowDeleteText}>
                      {eliminandoId === p.id ? 'Borrando...' : 'Eliminar'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </ScrollView>
        )}

        {/* VISTA 4: PLANILLA SEMANAL */}
        {tab === 'planilla' && (
          <ScrollView style={styles.content} contentContainerStyle={styles.scrollPad}>
            <View style={styles.planillaHeaderBar}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Planilla Semanal</Text>
              <View style={styles.planillaHeaderActions}>
                <TouchableOpacity style={styles.btnEditRate} onPress={abrirEditorTarifa}>
                  <Text style={styles.btnEditRateText}>Tarifa: L. {tarifaSemanaActiva.toFixed(2)}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.btnPdfTrigger}
                  onPress={() => setModalPdfVisible(true)}
                >
                  <Text style={styles.btnPdfTriggerText}>Exportar PDF</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Selector de Semana */}
            <View style={styles.weekSelectorBar}>
              <TouchableOpacity
                style={styles.weekNavBtn}
                onPress={() => setWeekOffset((prev) => prev - 1)}
              >
                <Text style={styles.weekNavBtnText}>◀ Anterior</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.weekCenterBox}
                onPress={() => setWeekOffset(0)}
              >
                <Text style={styles.weekLabelText}>{selectedWeek.label}</Text>
                <Text style={styles.weekSubText}>
                  {weekOffset === 0
                    ? 'Semana actual'
                    : weekOffset === -1
                    ? 'Semana pasada (toca para ir a hoy)'
                    : 'Toca para volver a semana actual'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.weekNavBtn}
                onPress={() => setWeekOffset((prev) => prev + 1)}
              >
                <Text style={styles.weekNavBtnText}>Siguiente ▶</Text>
              </TouchableOpacity>
            </View>

            {/* Totales de la semana seleccionada */}
            <View style={styles.weekSummaryStrip}>
              <View style={styles.weekSummaryItem}>
                <Text style={styles.weekSummaryLabel}>Libras Semana</Text>
                <Text style={styles.weekSummaryValue}>{resumenSemanaMetrics.libras.toFixed(2)} Lbs</Text>
              </View>
              <View style={styles.weekSummaryItem}>
                <Text style={styles.weekSummaryLabel}>Asistencias</Text>
                <Text style={styles.weekSummaryValue}>{resumenSemanaMetrics.dias} días</Text>
              </View>
              <View style={styles.weekSummaryItem}>
                <Text style={styles.weekSummaryLabel}>Total Planilla</Text>
                <Text style={[styles.weekSummaryValue, { color: '#c92a2a' }]}>
                  L. {resumenSemanaMetrics.pago.toFixed(2)}
                </Text>
              </View>
            </View>

            {cargandoPlanilla ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color="#5c3a21" />
                <Text style={styles.loadingText}>Calculando planilla de la semana...</Text>
              </View>
            ) : planillaSemanal.length === 0 ? (
              <Text style={styles.emptyText}>
                No hay registros de asistencia ni pesajes para la semana seleccionada.
              </Text>
            ) : (
              planillaSemanal.map((p) => {
                const workerObj = trabajadores.find((w) => w.id === p.id);
                return (
                  <TouchableOpacity
                    key={p.id}
                    activeOpacity={workerObj ? 0.7 : 1}
                    onPress={() => workerObj && abrirPerfilTrabajador(workerObj)}
                    style={styles.cardPlanilla}
                  >
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={styles.workerName}>{p.nombre}</Text>
                      <Text style={styles.workerId}>
                        Asistencias: {p.dias} | Ausencias: {p.ausencias} | {p.libras.toFixed(2)} Lbs
                      </Text>
                    </View>
                    <Text style={styles.planillaMonto}>L. {p.pago.toFixed(2)}</Text>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        )}

        {/* VISTA 5: REGISTRAR TRABAJADOR */}
        {tab === 'registrar' && (
          <ScrollView style={styles.content} contentContainerStyle={styles.scrollPad}>
            <Text style={styles.sectionTitle}>Registrar Nuevo Trabajador</Text>
            <Text style={styles.label}>Nombre Completo:</Text>
            <TextInput
              style={styles.inputField}
              placeholder="Ej. Juan Pérez"
              placeholderTextColor="#a3907c"
              value={nuevoNombre}
              onChangeText={setNuevoNombre}
            />
            <Text style={styles.label}>Número de Identidad:</Text>
            <TextInput
              style={styles.inputField}
              placeholder="Ej. 0301-1990-00123"
              placeholderTextColor="#a3907c"
              value={nuevaIdentidad}
              onChangeText={setNuevaIdentidad}
            />
            <TouchableOpacity
              disabled={guardandoTrabajador}
              style={[styles.btnSave, guardandoTrabajador && styles.btnDisabled]}
              onPress={registrarTrabajador}
            >
              <Text style={styles.btnSaveText}>
                {guardandoTrabajador ? 'Guardando...' : 'Guardar Trabajador'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>

      {/* MODAL 1: PERFIL DETALLADO Y ELIMINACIÓN */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, isTablet && { maxWidth: 540 }]}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.modalTitle}>{detalleTrabajador?.Nombre}</Text>
                <Text style={styles.modalSubtitle}>
                  ID: {detalleTrabajador?.['Numero de Identidad']}
                </Text>
              </View>
              <TouchableOpacity
                disabled={eliminandoId === `worker-${detalleTrabajador?.id}`}
                style={styles.btnDeleteWorker}
                onPress={() =>
                  detalleTrabajador &&
                  eliminarTrabajador(detalleTrabajador.id, detalleTrabajador.Nombre)
                }
              >
                <Text style={styles.btnDeleteWorkerText}>Eliminar Trabajador</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.sectionTitle, { marginTop: 14, marginBottom: 8 }]}>
              Historial (toca "Borrar" para eliminar un registro):
            </Text>

            <ScrollView style={{ maxHeight: 260 }}>
              {cargandoHistorial ? (
                <ActivityIndicator size="small" color="#5c3a21" style={{ marginVertical: 20 }} />
              ) : historialTrabajador.length === 0 ? (
                <Text style={styles.emptyText}>No hay registros recientes.</Text>
              ) : (
                historialTrabajador.map((h) => (
                  <View key={h.id} style={styles.modalHistoryRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: 'bold', color: '#5c3a21', fontSize: 13 }}>
                        Fecha: {h.fecha}
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          color: h.Asistencia === 'Ausente' ? '#c92a2a' : '#2b8a3e',
                        }}
                      >
                        {h.Asistencia || 'Presente'} • {Number(h.Libras || 0).toFixed(2)} Lbs • L.{' '}
                        {Number(h.pago_estimado || 0).toFixed(2)}
                      </Text>
                    </View>
                    <TouchableOpacity
                      disabled={eliminandoId === h.id}
                      style={styles.btnRowDelete}
                      onPress={() => eliminarCorte(h)}
                    >
                      <Text style={styles.btnRowDeleteText}>
                        {eliminandoId === h.id ? '...' : 'Borrar'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </ScrollView>

            <TouchableOpacity style={styles.btnCloseModal} onPress={() => setModalVisible(false)}>
              <Text style={styles.btnCloseModalText}>Cerrar Perfil</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: EDITAR TARIFA POR LIBRA */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={modalTarifaVisible}
        onRequestClose={() => !guardandoTarifa && setModalTarifaVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, isTablet && { maxWidth: 460 }]}>
            <Text style={styles.modalTitle}>Tarifa de Pago por Libra</Text>
            <Text style={styles.modalSubtitle}>
              Define cuánto se paga por libra cortada (en Lempiras).
            </Text>

            <Text style={styles.label}>Nuevo monto por libra (L.):</Text>
            <TextInput
              style={styles.input}
              placeholder="Ej. 3.50"
              placeholderTextColor="#a3907c"
              value={tarifaInput}
              onChangeText={setTarifaInput}
              keyboardType="decimal-pad"
            />

            <Text style={[styles.label, { marginBottom: 6 }]}>¿Cómo aplicar este cambio?</Text>
            <TouchableOpacity
              style={[styles.optionCard, !aplicarASemanaActual && styles.optionCardActive]}
              onPress={() => setAplicarASemanaActual(false)}
            >
              <Text style={styles.optionTitle}>
                {!aplicarASemanaActual ? '● ' : '○ '}Solo de ahora en adelante (Recomendado)
              </Text>
              <Text style={styles.optionDesc}>
                Mantiene intactas las planillas ya registradas y usa la nueva tarifa para próximos pesajes.
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.optionCard, aplicarASemanaActual && styles.optionCardActive]}
              onPress={() => setAplicarASemanaActual(true)}
            >
              <Text style={styles.optionTitle}>
                {aplicarASemanaActual ? '● ' : '○ '}Recalcular semana ({selectedWeek.label})
              </Text>
              <Text style={styles.optionDesc}>
                Actualiza la tarifa global y recalcula al instante los montos de la semana seleccionada.
              </Text>
            </TouchableOpacity>

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                disabled={guardandoTarifa}
                style={styles.btnCancelModal}
                onPress={() => setModalTarifaVisible(false)}
              >
                <Text style={styles.btnCancelModalText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={guardandoTarifa}
                style={[styles.btnSaveModal, guardandoTarifa && styles.btnDisabled]}
                onPress={guardarNuevaTarifa}
              >
                <Text style={styles.btnSaveModalText}>
                  {guardandoTarifa ? 'Guardando...' : 'Guardar Tarifa'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: EXPORTAR REPORTE SEMANAL EN PDF */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalPdfVisible}
        onRequestClose={() => setModalPdfVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, isTablet && { maxWidth: 560 }]}>
            <Text style={styles.modalTitle}>Reporte Semanal en PDF</Text>
            <Text style={styles.modalSubtitle}>
              Semana: {selectedWeek.label} ({selectedWeek.startISO} al {selectedWeek.endISO})
            </Text>

            <View style={styles.pdfPreviewBox}>
              <Text style={styles.pdfPreviewLine}>
                • Trabajadores con movimientos: <Text style={styles.bold}>{planillaSemanal.length}</Text>
              </Text>
              <Text style={styles.pdfPreviewLine}>
                • Total asistencias: <Text style={styles.bold}>{resumenSemanaMetrics.dias} días</Text>
              </Text>
              <Text style={styles.pdfPreviewLine}>
                • Total cortado:{' '}
                <Text style={styles.bold}>{resumenSemanaMetrics.libras.toFixed(2)} Lbs</Text>
              </Text>
              <Text style={styles.pdfPreviewLine}>
                • Tarifa de referencia:{' '}
                <Text style={styles.bold}>L. {tarifaSemanaActiva.toFixed(2)} / lb</Text>
              </Text>
              <Text style={[styles.pdfPreviewLine, { color: '#c92a2a', marginTop: 4 }]}>
                • Total Planilla:{' '}
                <Text style={styles.bold}>L. {resumenSemanaMetrics.pago.toFixed(2)}</Text>
              </Text>
              <Text style={styles.pdfPreviewHint}>
                El documento incluye resumen por trabajador, asistencias, ausencias, libras, tarifa aplicada y detalle diario.
              </Text>
            </View>

            <View style={styles.pdfActionsStack}>
              {Platform.OS === 'web' && (
                <>
                  <TouchableOpacity
                    disabled={exportandoPdf}
                    style={styles.btnSave}
                    onPress={handleDescargarPdf}
                  >
                    <Text style={styles.btnSaveText}>
                      {exportandoPdf ? 'Generando PDF...' : 'Descargar PDF (.pdf)'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.btnSecondaryAction} onPress={handleImprimirPdf}>
                    <Text style={styles.btnSecondaryActionText}>Imprimir / Vista Previa PDF</Text>
                  </TouchableOpacity>
                </>
              )}

              <TouchableOpacity
                disabled={exportandoPdf}
                style={styles.btnShareAction}
                onPress={handleCompartirReporte}
              >
                <Text style={styles.btnShareActionText}>
                  {Platform.OS === 'web'
                    ? 'Compartir PDF (WhatsApp / Correo)'
                    : 'Compartir Resumen Semanal'}
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.btnCloseModal}
              onPress={() => setModalPdfVisible(false)}
            >
              <Text style={styles.btnCloseModalText}>Cerrar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 4: CONFIRMACIÓN SEGURA MULTIPLATAFORMA */}
      <Modal
        animationType="fade"
        transparent={true}
        visible={confirmState.visible}
        onRequestClose={cerrarConfirmacion}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, isTablet && { maxWidth: 420 }]}>
            <Text style={styles.modalTitle}>{confirmState.title}</Text>
            <Text style={styles.confirmMessage}>{confirmState.message}</Text>

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                disabled={confirmState.loading}
                style={styles.btnCancelModal}
                onPress={cerrarConfirmacion}
              >
                <Text style={styles.btnCancelModalText}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={confirmState.loading}
                style={[
                  confirmState.destructive ? styles.btnDangerModal : styles.btnSaveModal,
                  confirmState.loading && styles.btnDisabled,
                ]}
                onPress={ejecutarConfirmacion}
              >
                <Text style={styles.btnSaveModalText}>
                  {confirmState.loading ? 'Procesando...' : confirmState.confirmLabel}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fcfbfa' },
  desktopConstrain: { maxWidth: 1080, width: '100%', alignSelf: 'center' },

  // Encabezado adaptable
  headerWrapper: {
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'center',
    backgroundColor: '#4a2e1a',
    borderBottomWidth: 3,
    borderBottomColor: '#c92a2a',
  },
  headerBgImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100%',
    opacity: 0.78,
    ...(Platform.OS === 'web' ? { objectFit: 'cover', objectPosition: 'center' } : {}),
  },
  headerScrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(38, 22, 11, 0.34)',
  },
  headerInner: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 8,
  },
  logoBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    marginRight: 12,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: '#ffffff',
  },
  logoImage: {
    width: '100%',
    height: '100%',
    ...(Platform.OS === 'web' ? { objectFit: 'cover' } : {}),
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 19,
    fontWeight: 'bold',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  headerSubtitle: {
    color: '#f8f3ec',
    fontSize: 11.5,
    fontWeight: '600',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btnInstallHeader: {
    backgroundColor: '#2b8a3e',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ffffff',
  },
  btnInstallHeaderText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: 'bold',
  },
  btnRefreshHeader: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  btnRefreshHeaderText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: 'bold',
  },

  // Navegación
  navOuter: {
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderColor: '#e4dcd3',
    width: '100%',
  },
  nav: { flexDirection: 'row' },
  navBtn: { flex: 1, paddingVertical: 11, alignItems: 'center' },
  navBtnActive: { borderBottomWidth: 3, borderBottomColor: '#2b8a3e' },
  navText: { fontWeight: 'bold', color: '#5c3a21', fontSize: 11 },
  navTextActive: { color: '#2b8a3e' },

  mainShell: { flex: 1, width: '100%' },
  content: { padding: 16, flex: 1 },
  scrollPad: { paddingBottom: 32 },
  sectionTitle: { fontSize: 16, fontWeight: 'bold', color: '#5c3a21', marginBottom: 12 },

  // Banner feedback
  bannerBox: {
    marginHorizontal: 16,
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bannerText: { flex: 1, fontSize: 12.5, fontWeight: '600', paddingRight: 8 },
  bannerClose: { fontSize: 14, fontWeight: 'bold', paddingHorizontal: 4 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 10 },
  loadingText: { fontSize: 12, color: '#7a6552' },

  // Dashboard grid & cards
  kpiGrid: { gap: 10 },
  kpiGridWide: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  kpiCardHalf: { width: '49%' },
  cardDashboard: {
    backgroundColor: '#ffffff',
    padding: 16,
    borderRadius: 12,
    marginBottom: 4,
    borderWidth: 1,
    borderColor: '#e4dcd3',
    borderLeftWidth: 5,
    borderLeftColor: '#2b8a3e',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  cardRateAccent: { borderLeftColor: '#5c3a21' },
  dashLabel: { fontSize: 12, color: '#7a6552', fontWeight: 'bold' },
  dashValue: { fontSize: 21, fontWeight: 'bold', color: '#5c3a21', marginTop: 4 },
  dashHint: { fontSize: 11, color: '#8c7355', marginTop: 6 },

  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  btnEditRate: {
    backgroundColor: '#f0eae1',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#5c3a21',
  },
  btnEditRateText: { color: '#5c3a21', fontWeight: 'bold', fontSize: 11.5 },

  quickActionsRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  quickBtn: {
    flex: 1,
    minWidth: 100,
    backgroundColor: '#ffffff',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e4dcd3',
  },
  quickBtnTitle: { fontSize: 13, fontWeight: 'bold', color: '#2b8a3e' },
  quickBtnSub: { fontSize: 11, color: '#7a6552', marginTop: 2 },

  pwaCard: {
    marginTop: 14,
    backgroundColor: '#f6f2eb',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#d4c7b8',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pwaTitle: { fontSize: 13, fontWeight: 'bold', color: '#5c3a21' },
  pwaText: { fontSize: 11.5, color: '#6b5644', marginTop: 3 },
  btnSaveSmall: { backgroundColor: '#2b8a3e', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 8 },
  btnSaveSmallText: { color: '#ffffff', fontWeight: 'bold', fontSize: 12 },

  // Asistencia
  diasContainer: { flexDirection: 'row', marginBottom: 12, maxHeight: 40 },
  diaChip: {
    backgroundColor: '#f0eae1',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 16,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#d4c7b8',
  },
  diaChipActive: { backgroundColor: '#2b8a3e', borderColor: '#2b8a3e' },
  diaChipText: { fontSize: 12, color: '#5c3a21', fontWeight: 'bold' },
  diaChipTextActive: { color: '#ffffff' },

  buscador: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d4c7b8',
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
    fontSize: 14,
    color: '#2c1e14',
  },
  card: {
    backgroundColor: '#ffffff',
    padding: 12,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#ede6dc',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  workerInfoTouchable: { flex: 1, paddingRight: 10 },
  workerName: { fontWeight: 'bold', fontSize: 14.5, color: '#2c1e14' },
  workerId: { fontSize: 12, color: '#8c7355', marginTop: 1 },
  statusBadgeText: { fontSize: 11.5, fontWeight: 'bold', marginTop: 3 },
  statusPendingText: { fontSize: 11, color: '#a3907c', marginTop: 3 },

  attendanceBtnGroup: { flexDirection: 'row', gap: 6 },
  btnPresente: {
    backgroundColor: '#e6f4ea',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2b8a3e',
  },
  btnPresenteActive: { backgroundColor: '#2b8a3e' },
  btnTextPresente: { color: '#2b8a3e', fontWeight: 'bold', fontSize: 11.5 },

  btnAusente: {
    backgroundColor: '#fce8e6',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#c92a2a',
  },
  btnAusenteActive: { backgroundColor: '#c92a2a' },
  btnTextAusente: { color: '#c92a2a', fontWeight: 'bold', fontSize: 11.5 },
  btnDisabled: { opacity: 0.55 },

  // Pesaje
  label: { fontSize: 12.5, fontWeight: 'bold', color: '#5c3a21', marginTop: 8 },
  ratePill: {
    backgroundColor: '#f0eae1',
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#d4c7b8',
  },
  ratePillText: { fontSize: 11.5, fontWeight: 'bold', color: '#5c3a21' },
  pickerContainer: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 8 },
  workerChip: {
    backgroundColor: '#f0eae1',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    marginRight: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#d4c7b8',
  },
  workerChipActive: { backgroundColor: '#5c3a21', borderColor: '#5c3a21' },
  chipText: { fontSize: 12, color: '#5c3a21' },
  chipTextActive: { color: '#ffffff', fontWeight: 'bold' },

  input: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d4c7b8',
    borderRadius: 8,
    padding: 12,
    fontSize: 18,
    fontWeight: 'bold',
    marginVertical: 8,
    color: '#2c1e14',
  },
  inputField: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d4c7b8',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    marginVertical: 8,
    color: '#2c1e14',
  },
  previewCalcText: { fontSize: 12.5, color: '#2b8a3e', fontWeight: 'bold', marginBottom: 4 },

  btnSave: { backgroundColor: '#2b8a3e', padding: 14, borderRadius: 8, alignItems: 'center', marginTop: 10 },
  btnSaveText: { color: '#ffffff', fontWeight: 'bold', fontSize: 15 },

  todaySubtotalBadge: {
    backgroundColor: '#e6f4ea',
    color: '#2b8a3e',
    fontSize: 11.5,
    fontWeight: 'bold',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  historyRow: {
    backgroundColor: '#fff5f5',
    padding: 11,
    borderRadius: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#f5c6cb',
  },
  historyText: { color: '#7a6552', fontSize: 12.5 },
  historyWeight: { fontWeight: 'bold', color: '#5c3a21', fontSize: 14, marginTop: 2 },
  btnRowDelete: {
    backgroundColor: '#fce8e6',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#c92a2a',
  },
  btnRowDeleteText: { color: '#c92a2a', fontWeight: 'bold', fontSize: 11.5 },

  // Planilla & semana
  planillaHeaderBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  planillaHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  btnPdfTrigger: {
    backgroundColor: '#5c3a21',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  btnPdfTriggerText: { color: '#ffffff', fontWeight: 'bold', fontSize: 12 },

  weekSelectorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#ffffff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#d4c7b8',
    padding: 8,
    marginBottom: 10,
  },
  weekNavBtn: {
    backgroundColor: '#f0eae1',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  weekNavBtnText: { color: '#5c3a21', fontWeight: 'bold', fontSize: 11.5 },
  weekCenterBox: { alignItems: 'center', flex: 1, paddingHorizontal: 6 },
  weekLabelText: { fontSize: 13, fontWeight: 'bold', color: '#2c1e14' },
  weekSubText: { fontSize: 10.5, color: '#8c7355', marginTop: 1 },

  weekSummaryStrip: {
    flexDirection: 'row',
    backgroundColor: '#f6f2eb',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e4dcd3',
    padding: 10,
    marginBottom: 12,
    justifyContent: 'space-between',
  },
  weekSummaryItem: { flex: 1, alignItems: 'center' },
  weekSummaryLabel: { fontSize: 10.5, color: '#7a6552', fontWeight: 'bold' },
  weekSummaryValue: { fontSize: 14, fontWeight: 'bold', color: '#2b8a3e', marginTop: 2 },

  cardPlanilla: {
    backgroundColor: '#ffffff',
    padding: 14,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#ede6dc',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  planillaMonto: { fontWeight: '800', color: '#c92a2a', fontSize: 15 },
  emptyText: { color: '#8c7355', textAlign: 'center', marginVertical: 14, fontSize: 13 },

  // Modales
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.52)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
  },
  modalContent: {
    backgroundColor: '#ffffff',
    width: '100%',
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 6,
  },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#5c3a21' },
  modalSubtitle: { fontSize: 13, color: '#8c7355', marginTop: 2, marginBottom: 10 },
  confirmMessage: { fontSize: 14, color: '#2c1e14', marginVertical: 12, lineHeight: 20 },

  btnDeleteWorker: {
    backgroundColor: '#fce8e6',
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#c92a2a',
  },
  btnDeleteWorkerText: { color: '#c92a2a', fontSize: 11.5, fontWeight: 'bold' },
  modalHistoryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f0eae1',
  },
  btnCloseModal: {
    backgroundColor: '#5c3a21',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 14,
  },
  btnCloseModalText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },

  optionCard: {
    borderWidth: 1,
    borderColor: '#d4c7b8',
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    backgroundColor: '#fcfbfa',
  },
  optionCardActive: {
    borderColor: '#2b8a3e',
    backgroundColor: '#eef8f0',
  },
  optionTitle: { fontSize: 13, fontWeight: 'bold', color: '#2c1e14' },
  optionDesc: { fontSize: 11.5, color: '#6b5644', marginTop: 3 },

  modalFooterRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btnCancelModal: {
    flex: 1,
    backgroundColor: '#f0eae1',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnCancelModalText: { color: '#5c3a21', fontWeight: 'bold', fontSize: 14 },
  btnSaveModal: {
    flex: 1,
    backgroundColor: '#2b8a3e',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnDangerModal: {
    flex: 1,
    backgroundColor: '#c92a2a',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnSaveModalText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },

  // PDF modal
  pdfPreviewBox: {
    backgroundColor: '#faf7f2',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e4dcd3',
    padding: 12,
    marginBottom: 12,
  },
  pdfPreviewLine: { fontSize: 13, color: '#2c1e14', marginBottom: 3 },
  pdfPreviewHint: { fontSize: 11.5, color: '#7a6552', marginTop: 8 },
  bold: { fontWeight: 'bold' },
  pdfActionsStack: { gap: 8 },
  btnSecondaryAction: {
    backgroundColor: '#f0eae1',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#5c3a21',
  },
  btnSecondaryActionText: { color: '#5c3a21', fontWeight: 'bold', fontSize: 14 },
  btnShareAction: {
    backgroundColor: '#1d4ed8',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnShareActionText: { color: '#ffffff', fontWeight: 'bold', fontSize: 14 },
});
