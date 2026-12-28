export const pt = {
  "search.placeholder": "Buscar configurações…",
  "search.clear": "Limpar busca",
  "search.empty": "Nenhuma configuração encontrada",

  "page.title": "Configurações",

  "group.general": "Geral",
  "group.intelligence": "Inteligência",
  "group.inputCapture": "Entrada e captura",
  "group.app": "Aplicativo",
  "group.data": "Dados",
  "nav.general": "Geral",
  "general.title": "Geral",
  "general.description": "Idioma e configurações básicas do aplicativo.",
  "general.autoSortConversations.label": "Mover chats ativos para o topo",
  "general.autoSortConversations.description":
    "Reordena os chats ao receber novas mensagens. Desative para manter a ordem de criação, com os novos chats no topo.",
  "general.autoUpdate.label": "Atualizações automáticas",
  "general.autoUpdate.description":
    "Baixa atualizações em segundo plano e as aplica ao sair, ou com um reinício discreto enquanto você está ausente e nada está em execução.",
  "general.confirmQuit.label": "Confirmar antes de sair",
  "general.confirmQuit.description":
    "Pergunta antes de o Cmd+Q fechar o Cetus, para que um deslize não interrompa agentes em execução.",
  "general.keepAwake.label": "Manter o Mac acordado enquanto trabalha",
  "general.keepAwake.description":
    "Impede a suspensão do sistema enquanto um turno do agente ou uma gravação de reunião estiver em andamento. A tela continua desligando e bloqueando; fechar a tampa continua suspendendo.",
  "nav.slash-commands": "Comandos de barra",
  "nav.launcher": "Inicializador",
  "nav.screen": "Contexto de tela",
  "nav.appearance": "Aparência",
  "nav.notifications": "Notificações",
  "nav.permissions": "Permissões",
  "nav.archived": "Conversas arquivadas",


  "notifications.title": "Notificações",
  "notifications.description":
    "Receba uma notificação na área de trabalho quando uma tarefa em segundo plano terminar ou precisar de você — útil para execuções longas de agentes no quadro.",
  "notifications.enable.label": "Ativar notificações",
  "notifications.enable.description":
    "Interruptor principal de todas as notificações da área de trabalho.",
  "notifications.blocked":
    "Seu sistema bloqueia as notificações. Permita-as para o Cetus nas configurações do sistema operacional.",
  "notifications.recheck": "Verificar novamente",
  "notifications.notifyAbout": "Notificar-me sobre",
  "notifications.behavior": "Comportamento",
  "notifications.mute.label": "Silenciar enquanto o Cetus estiver em foco",
  "notifications.mute.description":
    "Notificar somente quando a janela estiver em segundo plano.",
  "notifications.event.task_finished.label": "Tarefa concluída",
  "notifications.event.task_finished.description":
    "Uma execução de agente terminou — uma resposta de conversa, uma tarefa do quadro ou uma automação agendada (tenha tido sucesso ou erro).",
  "notifications.event.awaiting_input.label": "Precisa da sua intervenção",
  "notifications.event.awaiting_input.description":
    "O agente está aguardando que você responda a uma solicitação.",

  "launcher.title": "Inicializador rápido",
  "launcher.description":
    "Invoque um painel flutuante de qualquer lugar para iniciar uma sessão — opcionalmente com uma captura da sua tela como contexto.",
  "launcher.needAccessibility":
    "O inicializador precisa de acesso de Acessibilidade para detectar o gesto ⌘ em todo o sistema.",
  "launcher.grantAccess": "Conceder acesso",
  "launcher.openSettings": "Abrir Configurações",
  "launcher.accessibilityGranted": "● Acesso de Acessibilidade concedido",
  "launcher.needScreenRecording":
    "As capturas precisam de acesso de Gravação de tela — sem ele, o Cetus só consegue capturar seu papel de parede, não as janelas na tela.",
  "launcher.screenRecordingGranted": "● Acesso de Gravação de tela concedido",
  "launcher.macOnly": "O gesto global ⌘ está disponível apenas no macOS.",
  "launcher.enable.label": "Ativar inicializador rápido",
  "launcher.enable.description":
    "Acionador: {gesture}. Funciona mesmo quando o Cetus está em segundo plano.",
  "launcher.startup.label": "Iniciar ao ligar",
  "launcher.startup.description":
    "Inicia o Cetus na bandeja automaticamente ao fazer login.",
  "launcher.gesture.doubleCmd": "Tocar ⌘ duas vezes",
  "launcher.gesture.bothCmd": "Manter ambas as teclas ⌘",
  "launcher.gesture.label": "Gesto de acionamento",
  "launcher.gesture.description":
    "Como você invoca o painel de qualquer lugar.",
  "launcher.gesture.opt.both": "Ambos ⌘",
  "launcher.gesture.opt.bothOpt": "Ambos ⌥",
  "launcher.gesture.opt.double": "Tocar ⌘ duas vezes",
  "launcher.gesture.opt.off": "Desativado",
  "launcher.gesture.opt.doubleOpt": "Tocar ⌥ direito duas vezes",
  "launcher.fn.plain.label": "Início rápido",
  "launcher.fn.plain.description": "Abre o lançador (sem captura).",
  "launcher.fn.shot.label": "Início rápido + captura",
  "launcher.fn.shot.description":
    "Abre o lançador com uma captura da sua tela anexada.",
  "launcher.summon.label": "Invocar o Cetus",
  "launcher.summon.description":
    "Atalho global para trazer o Cetus para a frente, mudando de área de trabalho se estiver em outra.",
  "launcher.summon.placeholder": "Definir atalho",
  "launcher.summon.recording": "Pressione as teclas…",
  "launcher.summon.clear": "Limpar atalho",
  "launcher.session.label": "Sessão padrão",
  "launcher.session.description":
    "Inicie uma conversa nova ou continue a mais recente.",
  "launcher.session.opt.new": "Nova",
  "launcher.session.opt.last": "Última",
  "launcher.screenshot.label": "Captura por padrão",
  "launcher.screenshot.description":
    "Captura a tela como contexto sempre que o painel é aberto. Você ainda pode alternar isso a cada inicialização.",

  "appearance.title": "Aparência",
  "appearance.description":
    "Define o tema e as fontes usadas em todo o cetus. As alterações se aplicam instantaneamente.",
  "appearance.theme.label": "Tema",
  "appearance.theme.description":
    "Acompanhe a aparência do sistema ou fixe em claro ou escuro.",
  "appearance.permaLayers.label": "Renderização suave ao passar o mouse",
  "appearance.permaLayers.description":
    "Mantém os fades de hover em camadas de composição dedicadas para que as linhas não tremam em zoom fracionário. Usa mais memória gráfica; desative para comparar.",

  "screen.title": "Contexto de tela",
  "screen.description":
    "Captura sua tela periodicamente e a lê no dispositivo (OCR do Apple Vision) para que o agente possa lembrar no que você estava trabalhando. As imagens e o texto permanecem no seu Mac — nada é enviado.",
  "screen.macOnly":
    "A captura de tela é ajustada para o macOS; o OCR no dispositivo usa o Apple Vision.",
  "screen.browse": "Navegar pelos quadros capturados",
  "screen.enable.label": "Ativar captura de tela",
  "screen.enable.description":
    "Desativado por padrão. Quando ativo, o Cetus captura a tela com um temporizador em segundo plano.",
  "screen.interval.label": "Intervalo de captura",
  "screen.interval.description":
    "Segundos entre capturas. Quadros quase idênticos são ignorados automaticamente.",
  "screen.interval.unit": "s",
  "screen.retention.label": "Manter o histórico por",
  "screen.retention.description":
    "Quadros mais antigos são excluídos do disco. Defina 0 para manter para sempre.",
  "screen.retention.unit": "dias",
  "screen.ocr.label": "Ler texto no dispositivo (OCR)",
  "screen.ocr.description":
    "Use o Apple Vision para extrair o texto na tela para que o agente possa pesquisá-lo. É executado localmente.",
  "screen.excluded.label": "Apps excluídos",
  "screen.excluded.description":
    "Nomes de apps ou bundle ids separados por vírgulas. A captura é ignorada enquanto um destes estiver em primeiro plano (p. ex. 1Password, Mensagens).",
  "screen.frames.one":
    "{count} quadro capturado · o macOS pede permissão de Gravação de tela na primeira vez que a captura é executada.",
  "screen.frames.other":
    "{count} quadros capturados · o macOS pede permissão de Gravação de tela na primeira vez que a captura é executada.",

  "archived.title": "Conversas arquivadas",
  "archived.description":
    "Conversas que você arquivou da barra lateral. Restaure uma para trazê-la de volta, ou apague todas para liberar espaço — a exclusão é permanente.",
  "archived.loading": "Carregando…",
  "archived.empty": "Nenhuma conversa arquivada.",
  "archived.count.one": "{count} conversa arquivada",
  "archived.count.other": "{count} conversas arquivadas",
  "archived.deleteAllPrompt": "Excluir todas as {count}?",
  "archived.deleting": "Excluindo…",
  "archived.deleteAll": "Excluir todas",
  "archived.untitled": "Sem título",
  "archived.archivedOn": "Arquivada em {date}",
  "archived.restore": "Restaurar",
  "archived.deleteAria": "Excluir conversa",
  "archived.range": "{from}–{to} de {count}",
  "archived.previousPage": "Página anterior",
  "archived.nextPage": "Próxima página",

};
