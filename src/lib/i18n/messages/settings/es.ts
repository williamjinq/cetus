export const es = {
  "search.placeholder": "Buscar ajustes…",
  "search.clear": "Borrar búsqueda",
  "search.empty": "No hay ajustes coincidentes",

  "page.title": "Ajustes",

  "group.general": "General",
  "group.intelligence": "Inteligencia",
  "group.inputCapture": "Entrada y captura",
  "group.app": "Aplicación",
  "group.data": "Datos",
  "nav.general": "General",
  "general.title": "General",
  "general.description": "Idioma y ajustes básicos de la aplicación.",
  "general.autoSortConversations.label": "Mover chats activos arriba",
  "general.autoSortConversations.description":
    "Reordena los chats al recibir mensajes nuevos. Desactívalo para mantener el orden de creación, con los chats nuevos arriba.",
  "general.autoUpdate.label": "Actualizaciones automáticas",
  "general.autoUpdate.description":
    "Descarga actualizaciones en segundo plano y las aplica al salir, o con un reinicio discreto mientras no estás y no hay nada en curso.",
  "general.confirmQuit.label": "Confirmar antes de salir",
  "general.confirmQuit.description":
    "Pregunta antes de que Cmd+Q cierre Cetus para que un descuido no interrumpa los agentes en ejecución.",
  "general.keepAwake.label": "Mantener el Mac despierto mientras trabaja",
  "general.keepAwake.description":
    "Evita el reposo del sistema mientras se ejecuta un turno de agente o una grabación de reunión. La pantalla se sigue apagando y bloqueando; cerrar la tapa sigue suspendiendo.",
  "nav.slash-commands": "Comandos de barra",
  "nav.launcher": "Lanzador",
  "nav.screen": "Contexto de pantalla",
  "nav.appearance": "Apariencia",
  "nav.notifications": "Notificaciones",
  "nav.permissions": "Permisos",
  "nav.archived": "Chats archivados",


  "notifications.title": "Notificaciones",
  "notifications.description":
    "Recibe una notificación de escritorio cuando una tarea en segundo plano termine o requiera tu atención, muy útil para ejecuciones largas de agentes en el tablero.",
  "notifications.enable.label": "Activar notificaciones",
  "notifications.enable.description":
    "Interruptor principal de todas las notificaciones de escritorio.",
  "notifications.blocked":
    "Tu sistema bloquea las notificaciones. Permítelas para Cetus en los ajustes del sistema operativo.",
  "notifications.recheck": "Volver a comprobar",
  "notifications.notifyAbout": "Notificarme sobre",
  "notifications.behavior": "Comportamiento",
  "notifications.mute.label": "Silenciar mientras Cetus está en primer plano",
  "notifications.mute.description":
    "Notificar solo cuando la ventana está en segundo plano.",
  "notifications.event.task_finished.label": "Tarea finalizada",
  "notifications.event.task_finished.description":
    "Una ejecución de agente ha terminado: una respuesta de chat, una tarea del tablero o una automatización programada (haya tenido éxito o haya fallado).",
  "notifications.event.awaiting_input.label": "Necesita tu intervención",
  "notifications.event.awaiting_input.description":
    "El agente está esperando que respondas a una indicación.",

  "launcher.title": "Lanzador rápido",
  "launcher.description":
    "Invoca un panel flotante desde cualquier lugar para iniciar una sesión, opcionalmente con una captura de tu pantalla como contexto.",
  "launcher.needAccessibility":
    "El lanzador necesita acceso de Accesibilidad para detectar el gesto ⌘ en todo el sistema.",
  "launcher.grantAccess": "Conceder acceso",
  "launcher.openSettings": "Abrir Ajustes",
  "launcher.accessibilityGranted": "● Acceso de Accesibilidad concedido",
  "launcher.needScreenRecording":
    "Las capturas necesitan acceso de Grabación de pantalla; sin él, Cetus solo puede capturar tu fondo de pantalla, no las ventanas en pantalla.",
  "launcher.screenRecordingGranted":
    "● Acceso de Grabación de pantalla concedido",
  "launcher.macOnly": "El gesto global ⌘ solo está disponible en macOS.",
  "launcher.enable.label": "Activar lanzador rápido",
  "launcher.enable.description":
    "Activador: {gesture}. Funciona aunque Cetus esté en segundo plano.",
  "launcher.startup.label": "Iniciar al arrancar",
  "launcher.startup.description":
    "Inicia Cetus en la bandeja automáticamente al iniciar sesión.",
  "launcher.gesture.doubleCmd": "Pulsar ⌘ dos veces",
  "launcher.gesture.bothCmd": "Mantener ambas teclas ⌘",
  "launcher.gesture.label": "Gesto de activación",
  "launcher.gesture.description":
    "Cómo invocas el panel desde cualquier lugar.",
  "launcher.gesture.opt.both": "Ambas ⌘",
  "launcher.gesture.opt.bothOpt": "Ambas ⌥",
  "launcher.gesture.opt.double": "Pulsar ⌘ dos veces",
  "launcher.gesture.opt.off": "Desactivado",
  "launcher.gesture.opt.doubleOpt": "Pulsar ⌥ derecho dos veces",
  "launcher.fn.plain.label": "Lanzamiento rápido",
  "launcher.fn.plain.description": "Abre el lanzador (sin captura).",
  "launcher.fn.shot.label": "Lanzamiento rápido + captura",
  "launcher.fn.shot.description":
    "Abre el lanzador con una captura de tu pantalla adjunta.",
  "launcher.summon.label": "Invocar Cetus",
  "launcher.summon.description":
    "Atajo global para traer Cetus al frente, cambiando de escritorio si está en otro.",
  "launcher.summon.placeholder": "Definir atajo",
  "launcher.summon.recording": "Pulsa las teclas…",
  "launcher.summon.clear": "Borrar atajo",
  "launcher.session.label": "Sesión predeterminada",
  "launcher.session.description":
    "Inicia un chat nuevo o continúa el más reciente.",
  "launcher.session.opt.new": "Nuevo",
  "launcher.session.opt.last": "Último",
  "launcher.screenshot.label": "Captura por defecto",
  "launcher.screenshot.description":
    "Captura la pantalla como contexto cada vez que se abre el panel. Aún puedes alternarlo en cada inicio.",

  "appearance.title": "Apariencia",
  "appearance.description":
    "Define el tema y las fuentes que se usan en todo cetus. Los cambios se aplican al instante.",
  "appearance.theme.label": "Tema",
  "appearance.theme.description":
    "Sigue la apariencia del sistema, o fíjala en claro u oscuro.",
  "appearance.permaLayers.label": "Renderizado suave al pasar el cursor",
  "appearance.permaLayers.description":
    "Mantiene los fundidos de hover en capas de composición dedicadas para que las filas no tiemblen con zoom fraccionario. Usa más memoria gráfica; desactívalo para comparar.",

  "screen.title": "Contexto de pantalla",
  "screen.description":
    "Captura tu pantalla periódicamente y la lee en el dispositivo (OCR de Apple Vision) para que el agente pueda recordar en qué estabas trabajando. Las imágenes y el texto permanecen en tu Mac; no se sube nada.",
  "screen.macOnly":
    "La captura de pantalla está ajustada para macOS; el OCR en el dispositivo usa Apple Vision.",
  "screen.browse": "Explorar fotogramas capturados",
  "screen.enable.label": "Activar captura de pantalla",
  "screen.enable.description":
    "Desactivado por defecto. Cuando está activo, Cetus captura la pantalla con un temporizador en segundo plano.",
  "screen.interval.label": "Intervalo de captura",
  "screen.interval.description":
    "Segundos entre capturas. Los fotogramas casi idénticos se omiten automáticamente.",
  "screen.interval.unit": "s",
  "screen.retention.label": "Conservar el historial durante",
  "screen.retention.description":
    "Los fotogramas más antiguos se eliminan del disco. Pon 0 para conservarlos siempre.",
  "screen.retention.unit": "días",
  "screen.ocr.label": "Leer texto en el dispositivo (OCR)",
  "screen.ocr.description":
    "Usa Apple Vision para extraer el texto en pantalla y que el agente pueda buscarlo. Se ejecuta localmente.",
  "screen.excluded.label": "Apps excluidas",
  "screen.excluded.description":
    "Nombres de apps o bundle ids separados por comas. La captura se omite mientras una de estas está en primer plano (p. ej. 1Password, Mensajes).",
  "screen.frames.one":
    "{count} fotograma capturado · macOS pide permiso de Grabación de pantalla la primera vez que se ejecuta la captura.",
  "screen.frames.other":
    "{count} fotogramas capturados · macOS pide permiso de Grabación de pantalla la primera vez que se ejecuta la captura.",

  "archived.title": "Chats archivados",
  "archived.description":
    "Conversaciones que has archivado desde la barra lateral. Restaura una para recuperarla, o bórralas todas para liberar espacio: la eliminación es permanente.",
  "archived.loading": "Cargando…",
  "archived.empty": "No hay chats archivados.",
  "archived.count.one": "{count} chat archivado",
  "archived.count.other": "{count} chats archivados",
  "archived.deleteAllPrompt": "¿Eliminar los {count}?",
  "archived.deleting": "Eliminando…",
  "archived.deleteAll": "Eliminar todo",
  "archived.untitled": "Sin título",
  "archived.archivedOn": "Archivado el {date}",
  "archived.restore": "Restaurar",
  "archived.deleteAria": "Eliminar chat",
  "archived.range": "{from}–{to} de {count}",
  "archived.previousPage": "Página anterior",
  "archived.nextPage": "Página siguiente",

};
