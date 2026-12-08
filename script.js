const formatMoney = (val) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
const getID = () => Date.now().toString(36) + Math.random().toString(36).substr(2);
const escapeHTML = (value) => String(value || '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
})[character]);

const STORAGE_KEYS = {
    works: 'obras_works',
    activeWorkId: 'obras_activeWorkId',
    services: 'obras_services',
    budgets: 'obras_budgets',
    financials: 'obras_financials',
    workers: 'obras_workers',
    workLogs: 'obras_workLogs',
    vales: 'obras_vales',
    currentDraft: 'obras_currentBudgetDraft',
    companyLogo: 'obras_companyLogo',
    messageSettings: 'obras_messageSettings'
};

const PAYMENT_BUCKET = 'payment-proofs';
const EVIDENCE_BUCKET = 'work-evidence';
const MAX_EVIDENCE_FILE_SIZE = 50 * 1024 * 1024;
const getLocalDateISO = (date = new Date()) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};
const toDateISO = (value) => {
    if(typeof value !== 'string' || !value) return '';
    if(/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : '';
};
const isValidDateISO = (value) => {
    const dateISO = toDateISO(value);
    if(!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return false;
    const [year, month, day] = dateISO.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
};
const formatDateForDisplay = (value) => {
    const dateISO = toDateISO(value);
    if(!dateISO) return value || '';
    const [year, month, day] = dateISO.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('pt-BR');
};
const rentalBillableDays = (startDate, endDate) => {
    const start = toDateISO(startDate);
    const end = toDateISO(endDate);
    if(!start || !end || end < start) return 0;
    const startTime = Date.parse(`${start}T12:00:00Z`);
    const endTime = Date.parse(`${end}T12:00:00Z`);
    return Math.max(1, Math.floor((endTime - startTime) / 86400000));
};

const loadJSON = (key, fallback) => {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
};

const initialServices = [
    { id: 1, desc: 'Diária Pedreiro', unit: 'dia', value: 200.00 },
    { id: 2, desc: 'Diária Servente', unit: 'dia', value: 120.00 },
    { id: 3, desc: 'Reboco', unit: 'm²', value: 35.00 },
    { id: 4, desc: 'Pintura', unit: 'm²', value: 25.00 },
    { id: 5, desc: 'Assentamento Piso', unit: 'm²', value: 60.00 }
];

const defaultMessageSettings = {
    intro: 'Olá segue o orçamento conforme combinado!',
    footer: '⚠ Este orçamento refere-se apenas à mão de obra. Materiais não inclusos.\n✅ Válido por 15 dias.',
    hidePrices: false,
    sendMode: 'image'
};

const normalizeWork = (work) => {
    const source = work && typeof work === 'object' ? work : {};
    const name = typeof source.name === 'string' && source.name.trim() ? source.name.trim() : 'Obra sem nome';
    const client = typeof source.client === 'string' ? source.client : '';
    const draft = source.currentDraft && typeof source.currentDraft === 'object' ? source.currentDraft : {};

    return {
        id: source.id ? String(source.id) : getID(),
        name,
        client,
        archived: Boolean(source.archived),
        savedBudgets: Array.isArray(source.savedBudgets) ? source.savedBudgets : [],
        financials: Array.isArray(source.financials) ? source.financials : [],
        workers: Array.isArray(source.workers) ? source.workers : [],
        workLogs: Array.isArray(source.workLogs) ? source.workLogs : [],
        vales: Array.isArray(source.vales) ? source.vales : [],
        rentals: Array.isArray(source.rentals) ? source.rentals : [],
        purchases: Array.isArray(source.purchases) ? source.purchases : [],
        tasks: Array.isArray(source.tasks) ? source.tasks : [],
        evidence: Array.isArray(source.evidence) ? source.evidence : [],
        currentDraft: {
            client: typeof draft.client === 'string' ? draft.client : client,
            project: typeof draft.project === 'string' ? draft.project : name,
            items: Array.isArray(draft.items) ? draft.items : []
        }
    };
};

const createAppState = (data = {}) => {
    const works = Array.isArray(data.works)
        ? data.works.filter(work => work && typeof work === 'object').map(normalizeWork)
        : [];
    if(works.length === 0) {
        works.push(normalizeWork({
            id: 'obra-atual',
            name: 'Obra atual',
            savedBudgets: data.savedBudgets,
            financials: data.financials,
            workers: data.workers,
            workLogs: data.workLogs,
            vales: data.vales,
            rentals: data.rentals,
            purchases: data.purchases,
            tasks: data.tasks,
            evidence: data.evidence,
            currentDraft: data.currentDraft
        }));
    }
    if(!works.some(work => !work.archived)) works[0].archived = false;

    const requestedWorkId = data.activeWorkId ? String(data.activeWorkId) : '';
    const activeWorkId = works.some(work => work.id === requestedWorkId && !work.archived)
        ? requestedWorkId
        : (works.find(work => !work.archived) || works[0]).id;
    let appState;
    const activeWork = () => appState.works.find(work => work.id === appState.activeWorkId) || appState.works[0];

    appState = {
        services: Array.isArray(data.services) ? data.services : [...initialServices],
        companyLogo: typeof data.companyLogo === 'string' ? data.companyLogo : '',
        messageSettings: {
            ...defaultMessageSettings,
            ...(data.messageSettings && typeof data.messageSettings === 'object' ? data.messageSettings : {})
        },
        works,
        activeWorkId,
        get savedBudgets() { return activeWork().savedBudgets; },
        set savedBudgets(value) { activeWork().savedBudgets = value; },
        get financials() { return activeWork().financials; },
        set financials(value) { activeWork().financials = value; },
        get workers() { return activeWork().workers; },
        set workers(value) { activeWork().workers = value; },
        get workLogs() { return activeWork().workLogs; },
        set workLogs(value) { activeWork().workLogs = value; },
        get vales() { return activeWork().vales; },
        set vales(value) { activeWork().vales = value; },
        get rentals() { return activeWork().rentals; },
        set rentals(value) { activeWork().rentals = value; },
        get purchases() { return activeWork().purchases; },
        set purchases(value) { activeWork().purchases = value; },
        get tasks() { return activeWork().tasks; },
        set tasks(value) { activeWork().tasks = value; },
        get evidence() { return activeWork().evidence; },
        set evidence(value) { activeWork().evidence = value; }
    };
    return appState;
};

let state = createAppState({
    services: loadJSON(STORAGE_KEYS.services, [...initialServices]),
    savedBudgets: loadJSON(STORAGE_KEYS.budgets, []),
    financials: loadJSON(STORAGE_KEYS.financials, []),
    workers: loadJSON(STORAGE_KEYS.workers, []),
    workLogs: loadJSON(STORAGE_KEYS.workLogs, []),
    vales: loadJSON(STORAGE_KEYS.vales, []),
    companyLogo: localStorage.getItem(STORAGE_KEYS.companyLogo) || '',
    messageSettings: loadJSON(STORAGE_KEYS.messageSettings, {}),
    works: loadJSON(STORAGE_KEYS.works, null),
    activeWorkId: localStorage.getItem(STORAGE_KEYS.activeWorkId),
    currentDraft: loadJSON(STORAGE_KEYS.currentDraft, { client: '', project: '', items: [] })
});

const getActiveWork = () => state.works.find(work => work.id === state.activeWorkId) || state.works[0];
let currentBudgetItems = [...getActiveWork().currentDraft.items];
const supabaseConfig = window.SUPABASE_CONFIG || {};
const hasSupabaseConfig = Boolean(supabaseConfig.url && supabaseConfig.anonKey);
const hasAnySupabaseConfig = Boolean(supabaseConfig.url || supabaseConfig.anonKey);
let supabaseClient = null;
let currentUser = null;
let loadingUserId = null;
let cloudSaveTimer = null;
let cloudSaveQueue = Promise.resolve();

const TUTORIAL_VERSION = '1';
const TUTORIAL_STORAGE_KEY = 'mestredeobras_tutorial_version';
const tutorialSteps = [
    {
        tab: 'resumo',
        target: 'tour-dashboard-target',
        title: 'Resumo da obra',
        description: 'Veja os valores recebidos, as despesas, o saldo e os orçamentos. Aqui também aparecem alertas de prazos, devoluções e pagamentos pendentes.'
    },
    {
        tab: 'resumo',
        target: 'work-panel',
        title: 'Organize cada obra',
        description: 'Selecione uma obra para acessar seus próprios dados. No gerenciamento, você pode criar, arquivar e reativar obras sem misturar os históricos.'
    },
    {
        tab: 'orcamento',
        target: 'tour-budget-target',
        title: 'Monte e envie orçamentos',
        description: 'Adicione serviços, quantidades e valores, salve o orçamento e envie a proposta ao cliente pelo WhatsApp.'
    },
    {
        tab: 'historico',
        target: 'view-historico',
        title: 'Consulte o histórico',
        description: 'Encontre os orçamentos salvos para consultar ou continuar trabalhando neles.'
    },
    {
        tab: 'gestao',
        target: 'tour-finance-target',
        title: 'Controle financeiro e equipe',
        description: 'Registre entradas e saídas e acompanhe funcionários, locações e pagamentos vinculados ao caixa. Comprovantes podem ser anexados quando o Supabase estiver configurado.'
    },
    {
        tab: 'evolucao',
        target: 'tour-evidence-target',
        title: 'Registre a evolução',
        description: 'Adicione fotos e vídeos ao diário da obra. Você também pode selecionar registros para montar um relatório de progresso para o cliente, sem dados financeiros.'
    },
    {
        tab: 'gestao',
        target: 'planning-details',
        openDetails: 'planning-details',
        title: 'Acompanhe as etapas',
        description: 'Crie etapas com prazo, responsável e status. Depois, relacione evidências do diário para documentar o andamento.'
    },
    {
        tab: 'gestao',
        target: 'purchases-details',
        openDetails: 'purchases-details',
        title: 'Planeje materiais',
        description: 'Cadastre compras previstas e registre o custo real. O caixa só recebe uma saída quando você registra o pagamento, que pode ser parcial.'
    },
    {
        tab: 'relatorios',
        target: 'tour-reports-target',
        title: 'Gere relatórios',
        description: 'Escolha o período para consultar os resultados da obra, imprimir ou salvar em PDF e exportar os dados em CSV.'
    }
];
let currentTutorialStep = -1;
let currentTutorialTarget = null;
let tutorialReturnFocus = null;

window.switchTab = (tabName) => {
    document.querySelectorAll('.view-section').forEach(el => el.classList.add('hidden'));
    document.getElementById(`view-${tabName}`).classList.remove('hidden');
    
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('text-blue-600');
        btn.classList.add('text-gray-400');
    });
    
    const activeBtn = document.querySelector(`button[onclick="switchTab('${tabName}')"]`);
    if(activeBtn) {
        activeBtn.classList.remove('text-gray-400');
        activeBtn.classList.add('text-blue-600');
    }

    if(tabName === 'resumo') renderDashboard();
    if(tabName === 'historico') renderSavedBudgets();
    if(tabName === 'gestao') { renderFinancials(); renderWorkers(); renderRentals(); renderPurchases(); renderTasks(); }
    if(tabName === 'evolucao') renderEvidence();
    if(tabName === 'relatorios') renderReports();
};

const getTutorialStorageKey = () =>
    `${TUTORIAL_STORAGE_KEY}:${currentUser ? currentUser.id : 'local'}`;

const closeTutorial = (completed = false) => {
    if(currentTutorialTarget) currentTutorialTarget.classList.remove('tutorial-highlight');
    currentTutorialTarget = null;
    currentTutorialStep = -1;
    document.getElementById('tutorial-backdrop').classList.add('hidden');
    document.getElementById('tutorial-dialog').classList.add('hidden');
    document.removeEventListener('keydown', handleTutorialKeydown);
    if(completed) localStorage.setItem(getTutorialStorageKey(), TUTORIAL_VERSION);
    if(tutorialReturnFocus instanceof HTMLElement && tutorialReturnFocus.isConnected) {
        tutorialReturnFocus.focus();
    }
    tutorialReturnFocus = null;
};

const showTutorialStep = (index) => {
    const step = tutorialSteps[index];
    if(!step) return closeTutorial(true);
    if(step.tab) window.switchTab(step.tab);
    if(step.openDetails) document.getElementById(step.openDetails).open = true;

    if(currentTutorialTarget) currentTutorialTarget.classList.remove('tutorial-highlight');
    const target = document.getElementById(step.target);
    if(!target) {
        console.error(`Não foi possível localizar o elemento do tutorial: ${step.target}`);
        return closeTutorial(false);
    }

    currentTutorialStep = index;
    currentTutorialTarget = target;
    target.classList.add('tutorial-highlight');
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });

    document.getElementById('tutorial-progress').textContent =
        `Passo ${index + 1} de ${tutorialSteps.length}`;
    document.getElementById('tutorial-title').textContent = step.title;
    document.getElementById('tutorial-description').textContent = step.description;
    document.getElementById('tutorial-previous').disabled = index === 0;
    document.getElementById('tutorial-next').textContent =
        index === tutorialSteps.length - 1 ? 'Concluir' : 'Próximo';
};

const startTutorial = (force = false) => {
    if(document.getElementById('app-shell').classList.contains('hidden')) return;
    if(!force && localStorage.getItem(getTutorialStorageKey()) === TUTORIAL_VERSION) return;

    tutorialReturnFocus = document.activeElement;
    document.getElementById('tutorial-backdrop').classList.remove('hidden');
    document.getElementById('tutorial-dialog').classList.remove('hidden');
    document.addEventListener('keydown', handleTutorialKeydown);
    showTutorialStep(0);
    document.getElementById('tutorial-next').focus();
};

const maybeStartTutorial = () => startTutorial(false);

const handleTutorialKeydown = (event) => {
    if(event.key === 'Escape') {
        event.preventDefault();
        closeTutorial(true);
        return;
    }
    if(event.key !== 'Tab') return;

    const buttons = Array.from(document.querySelectorAll('#tutorial-dialog button:not(:disabled)'));
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if(event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
    } else if(!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
    }
};

document.getElementById('btn-open-tutorial').addEventListener('click', () => startTutorial(true));
document.getElementById('tutorial-skip').addEventListener('click', () => closeTutorial(true));
document.getElementById('tutorial-previous').addEventListener('click', () => {
    if(currentTutorialStep > 0) showTutorialStep(currentTutorialStep - 1);
});
document.getElementById('tutorial-next').addEventListener('click', () => {
    if(currentTutorialStep === tutorialSteps.length - 1) closeTutorial(true);
    else showTutorialStep(currentTutorialStep + 1);
});

const persistLocalData = () => {
    localStorage.setItem(STORAGE_KEYS.works, JSON.stringify(state.works));
    localStorage.setItem(STORAGE_KEYS.activeWorkId, state.activeWorkId);
    localStorage.setItem(STORAGE_KEYS.services, JSON.stringify(state.services));
    localStorage.setItem(STORAGE_KEYS.messageSettings, JSON.stringify(state.messageSettings));
    if(state.companyLogo) localStorage.setItem(STORAGE_KEYS.companyLogo, state.companyLogo);
    else localStorage.removeItem(STORAGE_KEYS.companyLogo);
    [
        STORAGE_KEYS.budgets,
        STORAGE_KEYS.financials,
        STORAGE_KEYS.workers,
        STORAGE_KEYS.workLogs,
        STORAGE_KEYS.vales,
        STORAGE_KEYS.currentDraft
    ].forEach((key) => localStorage.removeItem(key));
};

const getAppData = () => ({
    services: state.services,
    companyLogo: state.companyLogo,
    messageSettings: state.messageSettings,
    works: state.works,
    activeWorkId: state.activeWorkId
});

const setSyncStatus = (message, isError = false) => {
    const status = document.getElementById('sync-status');
    status.textContent = message;
    status.classList.toggle('text-red-600', isError);
    status.classList.toggle('text-gray-500', !isError);
};

const queueCloudSave = () => {
    if(!supabaseClient || !currentUser) return;

    clearTimeout(cloudSaveTimer);
    setSyncStatus('Salvando na nuvem...');
    cloudSaveTimer = setTimeout(() => {
        const userId = currentUser.id;
        const payload = {
            user_id: userId,
            data: getAppData(),
            updated_at: new Date().toISOString()
        };

        cloudSaveQueue = cloudSaveQueue
            .then(async () => {
                if(!currentUser || currentUser.id !== userId) return;
                const { error } = await supabaseClient
                    .from('user_app_data')
                    .upsert(payload, { onConflict: 'user_id' });
                if(error) throw error;
                if(currentUser && currentUser.id === userId) setSyncStatus('Sincronizado');
            })
            .catch((error) => {
                console.error('Falha ao sincronizar dados com o Supabase:', error);
                if(currentUser && currentUser.id === userId) {
                    setSyncStatus('Erro ao salvar na nuvem. Verifique a conexão e a configuração.', true);
                }
            });
    }, 700);
};

const saveData = () => {
    persistLocalData();
    renderDashboard();
    queueCloudSave();
};

const saveDataAndWait = async () => {
    persistLocalData();
    renderDashboard();
    clearTimeout(cloudSaveTimer);
    if(!supabaseClient || !currentUser) throw new Error('Faça login para salvar dados na nuvem.');

    const userId = currentUser.id;
    const payload = {
        user_id: userId,
        data: getAppData(),
        updated_at: new Date().toISOString()
    };
    const saveTask = cloudSaveQueue.then(async () => {
        if(!currentUser || currentUser.id !== userId) throw new Error('A sessão mudou. Entre novamente e tente salvar.');
        const { error } = await supabaseClient
            .from('user_app_data')
            .upsert(payload, { onConflict: 'user_id' });
        if(error) throw error;
        if(currentUser && currentUser.id === userId) setSyncStatus('Sincronizado');
    });

    cloudSaveQueue = saveTask.catch((error) => {
        console.error('Falha ao salvar os dados no Supabase:', error);
        if(currentUser && currentUser.id === userId) {
            setSyncStatus('Erro ao salvar na nuvem.', true);
        }
    });
    await saveTask;
};

const removeReceiptFiles = async (paths) => {
    for(let offset = 0; offset < paths.length; offset += 100) {
        const { error } = await supabaseClient
            .storage
            .from(PAYMENT_BUCKET)
            .remove(paths.slice(offset, offset + 100));
        if(error) throw error;
    }
};

const removeEvidenceFiles = async (paths) => {
    for(let offset = 0; offset < paths.length; offset += 100) {
        const { error } = await supabaseClient
            .storage
            .from(EVIDENCE_BUCKET)
            .remove(paths.slice(offset, offset + 100));
        if(error) throw error;
    }
};

const browserLibraries = {};
const loadBrowserLibrary = (src, globalName) => {
    if(window[globalName]) return Promise.resolve(window[globalName]);
    if(browserLibraries[src]) return browserLibraries[src];

    browserLibraries[src] = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = () => {
            if(window[globalName]) resolve(window[globalName]);
            else reject(new Error(`A biblioteca ${globalName} não carregou corretamente.`));
        };
        script.onerror = () => reject(new Error(`Não foi possível carregar ${globalName}. Confira sua conexão.`));
        document.head.appendChild(script);
    }).catch((error) => {
        delete browserLibraries[src];
        throw error;
    });
    return browserLibraries[src];
};

const createReceiptOCRWorker = async (onProgress) => {
    const tesseract = await loadBrowserLibrary(
        'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js',
        'Tesseract'
    );
    return tesseract.createWorker('por', undefined, {
        logger: ({ status, progress }) => {
            if(status === 'recognizing text' && Number.isFinite(progress)) {
                onProgress(`Reconhecendo texto (${Math.round(progress * 100)}%)...`);
            }
        }
    });
};

const getReceiptMimeType = (file) => {
    const extension = file.name.split('.').pop().toLowerCase();
    const mimeTypes = {
        pdf: 'application/pdf',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp'
    };
    const mimeType = file.type || mimeTypes[extension];
    if(!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new Error('Use uma imagem JPG, PNG ou WEBP, ou um arquivo PDF.');
    }
    if(file.size > 10 * 1024 * 1024) throw new Error('O comprovante deve ter no máximo 10 MB.');
    return mimeType;
};

const readReceiptFile = async (file, onProgress) => {
    const mimeType = getReceiptMimeType(file);
    const isPDF = mimeType === 'application/pdf';

    if(!isPDF) {
        onProgress('Carregando o reconhecedor de texto em português...');
        const worker = await createReceiptOCRWorker(onProgress);
        try {
            const { data } = await worker.recognize(file);
            return data.text || '';
        } finally {
            await worker.terminate();
        }
    }

    const pdfjs = await loadBrowserLibrary(
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
        'pdfjsLib'
    );
    pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pageCount = Math.min(pdf.numPages, 3);
    const pageTexts = [];
    let worker = null;

    try {
        for(let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
            onProgress(`Lendo página ${pageNumber} de ${pageCount}...`);
            const page = await pdf.getPage(pageNumber);
            const content = await page.getTextContent();
            let pageText = content.items
                .filter(item => typeof item.str === 'string')
                .map(item => `${item.str}${item.hasEOL ? '\n' : ' '}`)
                .join('');

            if(pageText.trim().length < 25) {
                if(!worker) worker = await createReceiptOCRWorker(onProgress);
                const viewport = page.getViewport({ scale: 1.5 });
                const canvas = document.createElement('canvas');
                canvas.width = Math.ceil(viewport.width);
                canvas.height = Math.ceil(viewport.height);
                const context = canvas.getContext('2d');
                await page.render({ canvasContext: context, viewport }).promise;
                const { data } = await worker.recognize(canvas);
                pageText = data.text || '';
            }
            pageTexts.push(pageText);
        }
    } finally {
        if(worker) await worker.terminate();
        await pdf.destroy();
    }

    if(pdf.numPages > pageCount) {
        onProgress(`Foram lidas as primeiras ${pageCount} páginas do PDF.`);
    }
    return pageTexts.join('\n');
};

const extractReceiptFields = (text) => {
    const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const findParty = (labels) => {
        for(let index = 0; index < lines.length; index++) {
            const line = normalize(lines[index]);
            const match = line.match(new RegExp(`^(?:${labels.join('|')})\\s*[:\\-]?\\s*(.*)$`, 'i'));
            if(!match) continue;
            const valueStart = match[0].length - match[1].length;
            const value = lines[index].slice(valueStart).trim();
            if(value) return value;
            if(lines[index + 1] && normalize(lines[index + 1]).length < 90) return lines[index + 1];
        }
        return '';
    };

    const moneyPattern = /R\$\s*([\d.]+,\d{2})/i;
    const labeledAmountLine = lines.find(line => {
        const normalized = normalize(line);
        return /^(valor|total|valor da transacao|valor transferido)\b/.test(normalized) && moneyPattern.test(line);
    });
    const amountMatch = (labeledAmountLine || text).match(moneyPattern);
    const value = amountMatch ? Number(amountMatch[1].replace(/\./g, '').replace(',', '.')) : '';
    const dateMatch = String(text || '').match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})\b/);
    const timeMatch = String(text || '').match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\b/);
    let timestamp = '';

    if(dateMatch && timeMatch) {
        let year = dateMatch[3];
        if(year.length === 2) year = `20${year}`;
        const day = dateMatch[1].padStart(2, '0');
        const month = dateMatch[2].padStart(2, '0');
        const date = `${year}-${month}-${day}T${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
        const parsedDate = new Date(date);
        if(parsedDate.getFullYear() === Number(year)
            && parsedDate.getMonth() + 1 === Number(month)
            && parsedDate.getDate() === Number(day)) timestamp = date;
    }

    return {
        from: findParty(['de', 'pagador', 'origem', 'remetente', 'transferido por', 'nome do pagador']),
        to: findParty(['para', 'recebedor', 'favorecido', 'destino', 'beneficiario', 'nome do recebedor']),
        value: Number.isFinite(value) && value > 0 ? value.toFixed(2) : '',
        timestamp
    };
};

const applyAppData = (data) => {
    if(!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('Os dados salvos na nuvem estão em um formato inválido.');
    }

    state = createAppState(data);
    currentBudgetItems = [...getActiveWork().currentDraft.items];
};

const renderAppData = () => {
    renderWorkManager();
    renderServices();
    renderCompanyLogo();
    renderMessageSettings();
    const activeWork = getActiveWork();
    currentBudgetItems = [...activeWork.currentDraft.items];
    const draft = activeWork.currentDraft;
    document.getElementById('client-name').value = draft.client || '';
    document.getElementById('client-project').value = draft.project || '';
    renderCurrentBudget();
    renderSavedBudgets();
    renderFinancials();
    renderWorkers();
    renderRentals();
    renderPurchases();
    renderTasks();
    if(!document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();
    renderReports();
    renderDashboard();
};

const clearLocalAppData = () => {
    Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
    state = createAppState({
        services: [...initialServices],
        companyLogo: '',
        messageSettings: { ...defaultMessageSettings }
    });
    currentBudgetItems = [...getActiveWork().currentDraft.items];
    renderAppData();
    document.getElementById('client-name').value = '';
    document.getElementById('client-project').value = '';
};

const renderWorkManager = () => {
    const select = document.getElementById('active-work-select');
    const list = document.getElementById('work-list');
    select.innerHTML = '';
    list.innerHTML = '';

    state.works.filter(work => !work.archived).forEach((work) => {
        const option = document.createElement('option');
        option.value = work.id;
        option.textContent = work.name;
        select.appendChild(option);
    });

    state.works.forEach((work) => {
        const row = document.createElement('div');
        row.className = 'flex justify-between items-center gap-2 border rounded bg-white p-2';
        const details = document.createElement('div');
        details.className = 'min-w-0';
        const title = document.createElement('strong');
        title.className = 'block truncate text-xs text-gray-700';
        title.textContent = work.name;
        const subtitle = document.createElement('span');
        subtitle.className = 'block truncate text-[10px] text-gray-500';
        subtitle.textContent = `${work.client || 'Sem cliente'}${work.archived ? ' · Arquivada' : ''}`;
        details.append(title, subtitle);

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'shrink-0 text-xs text-blue-700 underline';
        button.textContent = work.archived ? 'Reativar' : 'Arquivar';
        button.addEventListener('click', () => toggleWorkArchive(work.id));
        row.append(details, button);
        list.appendChild(row);
    });

    select.value = state.activeWorkId;
};

const toggleWorkArchive = (workId) => {
    const work = state.works.find(item => item.id === workId);
    if(!work) return;

    if(!work.archived && state.works.filter(item => !item.archived).length === 1) {
        return alert('Mantenha pelo menos uma obra ativa. Crie outra obra antes de arquivar esta.');
    }

    if(!confirm(work.archived
        ? `Reativar a obra "${work.name}"?`
        : `Arquivar "${work.name}"? Os dados e comprovantes serão mantidos.`)) return;

    work.archived = !work.archived;
    if(work.archived && state.activeWorkId === work.id) {
        state.activeWorkId = state.works.find(item => !item.archived).id;
        currentBudgetItems = [...getActiveWork().currentDraft.items];
    } else if(!work.archived) {
        state.activeWorkId = work.id;
        currentBudgetItems = [...work.currentDraft.items];
    }
    renderAppData();
    saveData();
};

document.getElementById('active-work-select').addEventListener('change', (event) => {
    const selectedWork = state.works.find(work => work.id === event.target.value);
    if(!selectedWork) return;

    state.activeWorkId = selectedWork.id;
    currentBudgetItems = [...selectedWork.currentDraft.items];
    renderAppData();
    saveData();
});

document.getElementById('form-add-work').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = document.getElementById('work-name').value.trim();
    const client = document.getElementById('work-client').value.trim();
    if(!name) return alert('Informe o nome da obra.');

    const work = normalizeWork({
        id: getID(),
        name,
        client,
        currentDraft: { client, project: name, items: [] }
    });
    state.works.push(work);
    state.activeWorkId = work.id;
    currentBudgetItems = [];
    event.target.reset();
    renderAppData();
    saveData();
});

const handleAuthSession = async (session, eventName) => {
    const gate = document.getElementById('auth-gate');
    const app = document.getElementById('app-shell');
    const message = document.getElementById('auth-message');
    const signInButton = document.getElementById('btn-sign-in');
    const signOutButton = document.getElementById('btn-sign-out');
    const userLabel = document.getElementById('auth-user');
    const resetButton = document.getElementById('btn-reset-app');

    if(!session || !session.user) {
        if(currentTutorialStep >= 0) closeTutorial(false);
        currentUser = null;
        loadingUserId = null;
        clearTimeout(cloudSaveTimer);
        app.classList.add('hidden');
        gate.classList.remove('hidden');
        document.getElementById('btn-open-tutorial').classList.add('hidden');
        signInButton.disabled = false;
        signInButton.classList.remove('hidden');
        signOutButton.classList.add('hidden');
        userLabel.classList.add('hidden');
        resetButton.classList.add('hidden');
        document.getElementById('proof-storage-notice').classList.remove('hidden');
        message.textContent = eventName === 'SIGNED_OUT' ? 'Você saiu da sua conta.' : 'Entre para acessar seus dados salvos na nuvem.';
        if(eventName === 'SIGNED_OUT') clearLocalAppData();
        return;
    }

    const user = session.user;
    if(currentUser && currentUser.id === user.id && (!app.classList.contains('hidden') || loadingUserId === user.id)) return;

    currentUser = user;
    loadingUserId = user.id;
    app.classList.add('hidden');
    gate.classList.remove('hidden');
    signInButton.disabled = true;
    signInButton.classList.add('hidden');
    message.textContent = 'Carregando seus dados...';

    try {
        const { data: savedData, error } = await supabaseClient
            .from('user_app_data')
            .select('data')
            .eq('user_id', user.id)
            .maybeSingle();
        if(error) throw error;
        if(!currentUser || currentUser.id !== user.id) return;

        if(savedData) {
            applyAppData(savedData.data);
            persistLocalData();
            renderAppData();
        } else {
            persistLocalData();
        }

        const displayName = user.user_metadata && user.user_metadata.full_name
            ? user.user_metadata.full_name
            : user.email || 'Conta Google';
        userLabel.textContent = displayName;
        userLabel.classList.remove('hidden');
        signOutButton.classList.remove('hidden');
        resetButton.classList.remove('hidden');
        document.getElementById('proof-storage-notice').classList.add('hidden');
        loadingUserId = null;
        gate.classList.add('hidden');
        app.classList.remove('hidden');
        document.getElementById('btn-open-tutorial').classList.remove('hidden');
        setSyncStatus(savedData ? 'Sincronizado' : 'Salvando seus dados na nuvem...');
        if(!savedData) queueCloudSave();
        maybeStartTutorial();
    } catch(error) {
        if(!currentUser || currentUser.id !== user.id) return;
        console.error('Não foi possível carregar os dados do Supabase:', error);
        loadingUserId = null;
        signInButton.disabled = false;
        signInButton.classList.remove('hidden');
        signInButton.textContent = 'Tentar novamente';
        userLabel.textContent = user.email || 'Conta Google';
        userLabel.classList.remove('hidden');
        signOutButton.classList.remove('hidden');
        resetButton.classList.add('hidden');
        message.textContent = `Não foi possível carregar seus dados: ${error.message || 'erro desconhecido'}. Confira a configuração do Supabase e tente novamente.`;
    }
};

const initializeAuthentication = () => {
    const gate = document.getElementById('auth-gate');
    const app = document.getElementById('app-shell');
    const message = document.getElementById('auth-message');

    if(!hasAnySupabaseConfig) {
        gate.classList.add('hidden');
        app.classList.remove('hidden');
        document.getElementById('btn-open-tutorial').classList.remove('hidden');
        setSyncStatus('Modo local — configure o Supabase para ativar login e sincronização.');
        maybeStartTutorial();
        return;
    }

    gate.classList.remove('hidden');
    app.classList.add('hidden');
    document.getElementById('btn-reset-app').classList.add('hidden');
    if(!hasSupabaseConfig) {
        message.textContent = 'Configuração incompleta. Preencha a URL e a chave anon/public em supabase-config.js.';
        document.getElementById('btn-sign-in').disabled = true;
        return;
    }

    if(!window.supabase || typeof window.supabase.createClient !== 'function') {
        message.textContent = 'Não foi possível carregar o cliente Supabase. Verifique sua conexão e recarregue a página.';
        document.getElementById('btn-sign-in').disabled = true;
        return;
    }

    try {
        supabaseClient = window.supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey);
        supabaseClient.auth.onAuthStateChange((event, session) => {
            setTimeout(() => { void handleAuthSession(session, event); }, 0);
        });

        supabaseClient.auth.getSession().then(({ data, error }) => {
            if(error) throw error;
            return handleAuthSession(data.session, 'INITIAL_SESSION');
        }).catch((error) => {
            console.error('Não foi possível iniciar a sessão Supabase:', error);
            message.textContent = `Erro ao verificar a sessão: ${error.message || 'erro desconhecido'}. Recarregue a página para tentar novamente.`;
        });
    } catch(error) {
        console.error('Configuração inválida do Supabase:', error);
        message.textContent = `Configuração inválida do Supabase: ${error.message || 'verifique a URL do projeto'}.`;
        document.getElementById('btn-sign-in').disabled = true;
    }
};

const renderMessageSettings = () => {
    const intro = document.getElementById('msg-intro');
    const footer = document.getElementById('msg-footer');
    const hidePrices = document.getElementById('hide-budget-prices');
    const sendMode = document.getElementById('budget-send-mode');

    if(intro) intro.value = state.messageSettings.intro || '';
    if(footer) footer.value = state.messageSettings.footer || '';
    if(hidePrices) hidePrices.checked = Boolean(state.messageSettings.hidePrices);
    if(sendMode) sendMode.value = state.messageSettings.sendMode || defaultMessageSettings.sendMode;
};

const persistMessageSettings = () => {
    state.messageSettings = {
        intro: document.getElementById('msg-intro')?.value || '',
        footer: document.getElementById('msg-footer')?.value || '',
        hidePrices: Boolean(document.getElementById('hide-budget-prices')?.checked),
        sendMode: document.getElementById('budget-send-mode')?.value || defaultMessageSettings.sendMode
    };
    saveData();
};

const renderCompanyLogo = () => {
    const preview = document.getElementById('company-logo-preview');
    const empty = document.getElementById('company-logo-empty');
    const removeBtn = document.getElementById('btn-remove-logo');

    if(!preview || !empty || !removeBtn) return;

    if(state.companyLogo) {
        preview.src = state.companyLogo;
        preview.classList.remove('hidden');
        empty.classList.add('hidden');
        removeBtn.classList.remove('hidden');
    } else {
        preview.removeAttribute('src');
        preview.classList.add('hidden');
        empty.classList.remove('hidden');
        removeBtn.classList.add('hidden');
    }
};

const resizeImageFile = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
        const img = new Image();
        img.onload = () => {
            const maxSide = 900;
            const ratio = Math.min(1, maxSide / Math.max(img.width, img.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * ratio));
            canvas.height = Math.max(1, Math.round(img.height * ratio));

            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/png'));
        };
        img.onerror = reject;
        img.src = reader.result;
    };

    reader.onerror = reject;
    reader.readAsDataURL(file);
});

const loadImageFromDataURL = (dataURL) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataURL;
});

const dataURLToFile = (dataURL, filename) => {
    const [header, base64] = dataURL.split(',');
    const mimeMatch = header.match(/data:(.*?);base64/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);

    for(let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }

    return new File([bytes], filename, { type: mime });
};

const canvasToFile = (canvas, filename) => new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
        if(!blob) {
            reject(new Error('Falha ao gerar imagem.'));
            return;
        }

        resolve(new File([blob], filename, { type: 'image/png' }));
    }, 'image/png', 0.95);
});

const downloadFile = (file) => {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
};

const drawJustifiedCanvasLine = (ctx, words, x, y, maxWidth, justify) => {
    if(!justify || words.length <= 1) {
        ctx.fillText(words.join(' '), x, y);
        return;
    }

    const wordsWidth = words.reduce((total, word) => total + ctx.measureText(word).width, 0);
    const spaceWidth = (maxWidth - wordsWidth) / (words.length - 1);
    let currentX = x;

    words.forEach((word, index) => {
        ctx.fillText(word, currentX, y);
        currentX += ctx.measureText(word).width + (index < words.length - 1 ? spaceWidth : 0);
    });
};

const wrapCanvasText = (ctx, text, x, y, maxWidth, lineHeight) => {
    const paragraphs = String(text || '').split('\n');
    let currentY = y;

    paragraphs.forEach((paragraph) => {
        const words = paragraph.trim().split(/\s+/).filter(Boolean);
        const wrappedLines = [];
        let builtLine = '';

        words.forEach((word) => {
            const testLine = builtLine ? `${builtLine} ${word}` : word;
            if(ctx.measureText(testLine).width > maxWidth && builtLine) {
                wrappedLines.push(builtLine.split(' '));
                builtLine = word;
            } else {
                builtLine = testLine;
            }
        });

        if(builtLine) wrappedLines.push(builtLine.split(' '));

        wrappedLines.forEach((lineWords, index) => {
            const isLastLine = index === wrappedLines.length - 1;
            const lineWidth = ctx.measureText(lineWords.join(' ')).width;
            const shouldJustify = !isLastLine && lineWidth > maxWidth * 0.55;

            drawJustifiedCanvasLine(ctx, lineWords, x, currentY, maxWidth, shouldJustify);
            currentY += lineHeight;
        });

        if(wrappedLines.length === 0) currentY += lineHeight;
    });

    return currentY;
};

const countWrappedCanvasLines = (ctx, text, maxWidth) => {
    return String(text || '').split('\n').reduce((total, paragraph) => {
        const words = paragraph.trim().split(/\s+/).filter(Boolean);
        let builtLine = '';
        let lineCount = 0;

        words.forEach((word) => {
            const testLine = builtLine ? `${builtLine} ${word}` : word;
            if(ctx.measureText(testLine).width > maxWidth && builtLine) {
                lineCount++;
                builtLine = word;
            } else {
                builtLine = testLine;
            }
        });

        return total + (builtLine ? lineCount + 1 : 1);
    }, 0);
};

const fitCanvasText = (ctx, text, maxWidth) => {
    const value = String(text || '');
    if(ctx.measureText(value).width <= maxWidth) return value;

    let fitted = value;
    while(fitted.length > 1 && ctx.measureText(`${fitted}...`).width > maxWidth) {
        fitted = fitted.slice(0, -1);
    }

    return `${fitted}...`;
};

const getCurrentBudgetDetails = () => {
    let total = 0;
    const items = currentBudgetItems.map(item => {
        const service = state.services.find(serv => serv.id == item.serviceId);
        if(!service) return null;

        const subtotal = item.qty * service.value;
        total += subtotal;

        return {
            desc: service.desc,
            unit: service.unit,
            qty: item.qty,
            value: service.value,
            subtotal
        };
    }).filter(Boolean);

    return { items, total };
};

const buildBudgetMessage = ({ hidePrices = false } = {}) => {
    const client = document.getElementById('client-name').value || 'Cliente';
    const project = document.getElementById('client-project').value || 'Obra';
    const intro = document.getElementById('msg-intro').value;
    const footer = document.getElementById('msg-footer').value;
    const date = new Date().toLocaleDateString('pt-BR');
    const { items, total } = getCurrentBudgetDetails();

    let msg = hidePrices ? `*🏗 QUANTITATIVO DE OBRA 🏗*\n\n` : `*🏗 ORÇAMENTO DE OBRA 🏗*\n\n`;
    if(intro) msg += `${intro}\n\n`;

    msg += `👤 Cliente: ${client}\n`;
    msg += `🏠 Obra: ${project}\n`;
    msg += `📅 Data: ${date}\n\n`;
    msg += `📋 DETALHAMENTO DOS SERVIÇOS:\n\n`;

    items.forEach((item) => {
        msg += `🔸 ${item.desc}\n`;
        if(hidePrices) {
            msg += `   Quantidade: ${item.qty} ${item.unit}\n\n`;
        } else {
            msg += `   ${item.qty} ${item.unit} x ${formatMoney(item.value)}\n`;
            msg += `   Subtotal: ${formatMoney(item.subtotal)}\n\n`;
        }
    });

    if(!hidePrices) {
        msg += `─────────────────────\n`;
        msg += `💰 *VALOR TOTAL: ${formatMoney(total)}*\n`;
        msg += `─────────────────────\n\n`;
    }

    if(footer) msg += `${footer}`;

    return msg;
};

const generateBudgetImage = async ({ hidePrices = false } = {}) => {
    const client = document.getElementById('client-name').value || 'Cliente';
    const project = document.getElementById('client-project').value || 'Obra';
    const footer = document.getElementById('msg-footer').value;
    const date = new Date().toLocaleDateString('pt-BR');
    const { items, total } = getCurrentBudgetDetails();
    const canvas = document.createElement('canvas');
    const width = 1080;
    let logo = null;
    let headerHeight = 300;

    if(state.companyLogo) {
        try {
            logo = await loadImageFromDataURL(state.companyLogo);
            headerHeight = Math.round(width * (logo.height / logo.width));
        } catch {
            logo = null;
        }
    }

    const titleTop = headerHeight;
    const titleHeight = 170;
    const clientTop = titleTop + titleHeight + 50;
    const servicesTop = clientTop + 250;
    const rowHeight = hidePrices ? 112 : 170;
    canvas.width = width;
    const measureCtx = canvas.getContext('2d');
    measureCtx.font = '500 26px Inter, Arial';

    const footerLineCount = footer ? countWrappedCanvasLines(measureCtx, footer, width - 180) : 0;
    const footerBlockHeight = footer ? 60 + (footerLineCount * 38) : 0;
    const itemsBlockHeight = 34 + (items.length * (rowHeight + 26));
    const totalBlockHeight = hidePrices ? 42 : 172;
    const height = Math.max(1920, servicesTop + itemsBlockHeight + totalBlockHeight + footerBlockHeight + 90);

    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f3f4f6';
    ctx.fillRect(0, 0, width, height);

    if(logo) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, headerHeight);
        ctx.drawImage(logo, 0, 0, width, headerHeight);
    } else {
        ctx.fillStyle = '#1d4ed8';
        ctx.fillRect(0, 0, width, headerHeight);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 92px Inter, Arial';
        ctx.fillText('MO', 470, 184);
    }

    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, titleTop, width, titleHeight);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 50px Inter, Arial';
    ctx.textAlign = 'center';
    ctx.fillText(hidePrices ? 'QUANTITATIVO DE OBRA' : 'ORÇAMENTO DE OBRA', width / 2, titleTop + 72);
    ctx.font = '500 28px Inter, Arial';
    ctx.fillText(`Emitido em ${date}`, width / 2, titleTop + 122);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(56, clientTop, width - 112, 178);
    ctx.fillStyle = '#111827';
    ctx.font = '700 38px Inter, Arial';
    ctx.fillText(fitCanvasText(ctx, client, width - 172), 86, clientTop + 72);
    ctx.fillStyle = '#4b5563';
    ctx.font = '500 30px Inter, Arial';
    ctx.fillText(fitCanvasText(ctx, project, width - 172), 86, clientTop + 124);

    let y = servicesTop;
    ctx.fillStyle = '#111827';
    ctx.font = '700 34px Inter, Arial';
    ctx.fillText('Serviços', 56, y);
    y += 34;

    items.forEach((item, index) => {
        y += 26;
        ctx.fillStyle = index % 2 === 0 ? '#ffffff' : '#f1f5f9';
        ctx.fillRect(56, y - 28, width - 112, rowHeight);

        ctx.fillStyle = '#111827';
        ctx.font = '700 31px Inter, Arial';
        ctx.fillText(fitCanvasText(ctx, item.desc, 900), 86, y + 24);

        ctx.fillStyle = '#4b5563';
        ctx.font = '500 27px Inter, Arial';
        if(hidePrices) {
            ctx.fillText(`Quantidade: ${item.qty} ${item.unit}`, 86, y + 76);
        } else {
            ctx.fillText(`${item.qty} ${item.unit} x ${formatMoney(item.value)}`, 86, y + 70);
            ctx.fillStyle = '#047857';
            ctx.font = '700 30px Inter, Arial';
            ctx.fillText(formatMoney(item.subtotal), 760, y + 122);
        }

        y += rowHeight;
    });

    if(!hidePrices) {
        y += 34;
        ctx.fillStyle = '#dcfce7';
        ctx.fillRect(56, y, width - 112, 96);
        ctx.fillStyle = '#166534';
        ctx.font = '700 34px Inter, Arial';
        ctx.fillText('Valor total', 86, y + 60);
        ctx.font = '700 42px Inter, Arial';
        ctx.fillText(formatMoney(total), 710, y + 60);
        y += 138;
    } else {
        y += 42;
    }

    if(footer) {
        y += 16;
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(110, y, width - 220, 2);
        y += 42;
        ctx.fillStyle = '#374151';
        ctx.font = '500 26px Inter, Arial';
        wrapCanvasText(ctx, footer, 90, y, width - 180, 38);
    }

    return canvasToFile(canvas, hidePrices ? 'quantitativo-de-obra.png' : 'orcamento-de-obra.png');
};

const shareBudgetImage = async (imageFile) => {
    const shareData = {
        title: 'Orçamento de Obra',
        files: [imageFile]
    };

    if(navigator.share && navigator.canShare && navigator.canShare(shareData)) {
        await navigator.share(shareData);
        return true;
    }

    return false;
};

const shareBudgetTextWithLogo = async (msg) => {
    if(!navigator.share) return false;

    if(state.companyLogo && navigator.canShare) {
        const logoFile = dataURLToFile(state.companyLogo, 'logo-da-empresa.png');
        const shareData = {
            title: 'Orçamento de Obra',
            text: msg,
            files: [logoFile]
        };

        if(navigator.canShare(shareData)) {
            await navigator.share(shareData);
            return true;
        }
    }

    await navigator.share({ title: 'Orçamento de Obra', text: msg });
    return true;
};

const persistCurrentBudgetDraft = () => {
    const client = document.getElementById('client-name')?.value || '';
    const project = document.getElementById('client-project')?.value || '';
    getActiveWork().currentDraft = { client, project, items: currentBudgetItems };
    persistLocalData();
    queueCloudSave();
};

const renderServices = () => {
    const container = document.getElementById('service-list-container');
    const select = document.getElementById('budget-service-select');
    
    container.innerHTML = '';
    select.innerHTML = '<option value="">Selecione um serviço...</option>';

    state.services.forEach(s => {
        const div = document.createElement('div');
        div.className = 'flex justify-between items-center bg-white p-2 border rounded text-xs';
        div.innerHTML = `
            <span><strong>${s.desc}</strong> (${formatMoney(s.value)}/${s.unit})</span>
            <button onclick="deleteService(${s.id})" class="text-red-500 font-bold px-2">×</button>
        `;
        container.appendChild(div);

        const opt = document.createElement('option');
        opt.value = s.id;
        opt.innerText = `${s.desc} - ${formatMoney(s.value)}`;
        select.appendChild(opt);
    });
};

const renderCurrentBudget = () => {
    const list = document.getElementById('budget-items-list');
    const totalEl = document.getElementById('budget-total');
    list.innerHTML = '';
    
    let total = 0;

    if (currentBudgetItems.length === 0) {
        list.innerHTML = '<li class="py-4 text-center text-gray-400 italic text-xs">Nenhum item lançado.</li>';
    }

    currentBudgetItems.forEach((item, idx) => {
        const s = state.services.find(serv => serv.id == item.serviceId);
        if(!s) return;
        const subtotal = item.qty * s.value;
        total += subtotal;

        const li = document.createElement('li');
        li.className = 'flex justify-between items-center py-2 border-b border-gray-50';
        li.innerHTML = `
            <div>
                <div class="font-bold text-gray-700">${s.desc}</div>
                <div class="text-xs text-gray-500">${item.qty} ${s.unit} x ${formatMoney(s.value)}</div>
            </div>
            <div class="flex items-center">
                <span class="font-bold text-gray-900 mr-3">${formatMoney(subtotal)}</span>
                <button onclick="removeItem(${idx})" class="text-red-400 text-xs">🗑️</button>
            </div>
        `;
        list.appendChild(li);
    });

    totalEl.innerText = formatMoney(total);
    persistCurrentBudgetDraft();
};

document.getElementById('btn-reset-app').addEventListener('click', async () => {
    if(!confirm('Limpar todos os dados do app?')) return;
    const proofPaths = state.works.flatMap(work => work.financials.map(item => item.proofPath).filter(Boolean));
    const evidencePaths = state.works.flatMap(work => work.evidence.map(item => item.path).filter(Boolean));
    clearLocalAppData();
    renderSavedBudgets();
    renderFinancials();
    renderWorkers();

    try {
        if(supabaseClient && currentUser) await saveDataAndWait();
        else saveData();
    } catch(error) {
        console.error('Falha ao salvar a limpeza dos dados:', error);
        alert(`Os dados foram limpos neste dispositivo, mas não foi possível sincronizar a limpeza: ${error.message || 'erro desconhecido'}.`);
        return;
    }

    if(proofPaths.length && supabaseClient && currentUser) {
        try {
            await removeReceiptFiles(proofPaths);
        } catch(error) {
            console.error('Falha ao limpar comprovantes do Storage:', error);
            alert(`Os lançamentos foram limpos, mas alguns arquivos não puderam ser removidos: ${error.message || 'erro desconhecido'}.`);
        }
    }
    if(evidencePaths.length && supabaseClient && currentUser) {
        try {
            await removeEvidenceFiles(evidencePaths);
        } catch(error) {
            console.error('Falha ao limpar mídias do Storage:', error);
            alert(`Os dados foram limpos, mas algumas mídias não puderam ser removidas: ${error.message || 'erro desconhecido'}.`);
        }
    }
});

document.getElementById('btn-sign-in').addEventListener('click', async () => {
    const button = document.getElementById('btn-sign-in');
    const message = document.getElementById('auth-message');
    button.disabled = true;
    message.textContent = 'Redirecionando para o Google...';

    try {
        if(currentUser) {
            await handleAuthSession({ user: currentUser }, 'RETRY');
            return;
        }
        const { error } = await supabaseClient.auth.signInWithOAuth({
            provider: 'google',
            options: { redirectTo: window.location.href }
        });
        if(error) throw error;
    } catch(error) {
        console.error('Falha ao iniciar login com Google:', error);
        message.textContent = `Não foi possível iniciar o login: ${error.message || 'erro desconhecido'}.`;
        button.disabled = false;
    }
});

document.getElementById('btn-sign-out').addEventListener('click', async () => {
    try {
        const { error } = await supabaseClient.auth.signOut();
        if(error) throw error;
    } catch(error) {
        console.error('Falha ao sair da conta:', error);
        setSyncStatus(`Não foi possível sair: ${error.message || 'erro desconhecido'}.`, true);
    }
});

document.getElementById('form-add-service').addEventListener('submit', (e) => {
    e.preventDefault();
    const desc = document.getElementById('service-desc').value.trim();
    const unit = document.getElementById('service-unit').value.trim();
    const value = parseFloat(document.getElementById('service-value').value);

    if(!desc || !unit || !Number.isFinite(value) || value <= 0) {
        return alert('Preencha descrição, unidade e um valor válido maior que zero.');
    }
    
    state.services.push({ id: Date.now(), desc, unit, value });
    saveData();
    renderServices();
    e.target.reset();
});

window.deleteService = (id) => {
    if(confirm('Apagar serviço?')) {
        state.services = state.services.filter(s => s.id !== id);
        saveData();
        renderServices();
    }
};

document.getElementById('form-add-item').addEventListener('submit', (e) => {
    e.preventDefault();
    const serviceId = document.getElementById('budget-service-select').value;
    const qty = parseFloat(document.getElementById('budget-item-qty').value);
    const serviceExists = state.services.some((serv) => String(serv.id) === String(serviceId));
    
    if(!serviceId || !serviceExists || !Number.isFinite(qty) || qty <= 0) {
        return alert('Selecione um serviço e informe uma quantidade válida maior que zero.');
    }

    currentBudgetItems.push({ serviceId, qty });
    renderCurrentBudget();
    document.getElementById('budget-item-qty').value = '';
});

window.removeItem = (idx) => {
    currentBudgetItems.splice(idx, 1);
    renderCurrentBudget();
};

document.getElementById('btn-clear-current').addEventListener('click', () => {
    if(confirm('Limpar itens da tela?')) {
        currentBudgetItems = [];
        document.getElementById('client-name').value = '';
        document.getElementById('client-project').value = '';
        renderCurrentBudget();
    }
});

document.getElementById('btn-save-budget').addEventListener('click', () => {
    if(currentBudgetItems.length === 0) return alert('Orçamento vazio!');
    const client = document.getElementById('client-name').value || 'Cliente s/ nome';
    const project = document.getElementById('client-project').value || 'Obra';
    
    let total = 0;
    const itemsToSave = currentBudgetItems.map(item => {
        const s = state.services.find(serv => serv.id == item.serviceId);
        if(s) total += (item.qty * s.value);
        return { ...item, desc: s ? s.desc : '?', unit: s ? s.unit : '', value: s ? s.value : 0 };
    });

    state.savedBudgets.unshift({
        id: getID(),
        date: new Date().toLocaleDateString('pt-BR'),
        client,
        project,
        items: itemsToSave,
        total
    });
    saveData();
    alert('Orçamento salvo no Histórico! 📂');
});

document.getElementById('company-logo-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if(!file) return;

    if(!file.type.startsWith('image/')) {
        e.target.value = '';
        return alert('Selecione uma imagem válida para a logo.');
    }

    try {
        state.companyLogo = await resizeImageFile(file);
        saveData();
        renderCompanyLogo();
    } catch {
        alert('Não foi possível carregar a logo. Tente outra imagem.');
    } finally {
        e.target.value = '';
    }
});

document.getElementById('btn-remove-logo').addEventListener('click', () => {
    state.companyLogo = '';
    saveData();
    renderCompanyLogo();
});

document.getElementById('msg-intro').addEventListener('input', persistMessageSettings);
document.getElementById('msg-footer').addEventListener('input', persistMessageSettings);
document.getElementById('hide-budget-prices').addEventListener('change', persistMessageSettings);
document.getElementById('budget-send-mode').addEventListener('change', persistMessageSettings);

document.getElementById('btn-whatsapp').addEventListener('click', async () => {
    if(currentBudgetItems.length === 0) return alert('Adicione itens ao orçamento!');

    const hidePrices = document.getElementById('hide-budget-prices').checked;
    const sendMode = document.getElementById('budget-send-mode').value;
    const msg = buildBudgetMessage({ hidePrices });

    if(sendMode === 'image') {
        try {
            const imageFile = await generateBudgetImage({ hidePrices });
            const shared = await shareBudgetImage(imageFile);
            if(shared) return;

            downloadFile(imageFile);
            alert('Este navegador não permite anexar a foto automaticamente. Baixei a foto do orçamento para você anexar manualmente no WhatsApp.');
            return;
        } catch {
            alert('Não foi possível gerar a foto do orçamento.');
            return;
        }
    }

    try {
        const shared = await shareBudgetTextWithLogo(msg);
        if(shared) return;
    } catch {
        return;
    }

    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(msg)}`, '_blank');
});

const renderSavedBudgets = () => {
    const container = document.getElementById('saved-budgets-list');
    container.innerHTML = '';

    if(state.savedBudgets.length === 0) {
        container.innerHTML = '<p class="text-center text-gray-400 mt-10">Nenhum orçamento salvo ainda.</p>';
        return;
    }

    state.savedBudgets.forEach(b => {
        const card = document.createElement('div');
        card.className = 'card p-3 border-l-4 border-gray-400';
        card.innerHTML = `
            <div class="flex justify-between items-start">
                <div>
                    <h3 class="font-bold text-gray-800">${b.client}</h3>
                    <p class="text-xs text-gray-500">${b.project} • ${b.date}</p>
                </div>
                <div class="text-right">
                    <span class="block font-bold text-green-700">${formatMoney(b.total)}</span>
                    <button onclick="deleteSavedBudget('${b.id}')" class="text-xs text-red-400 mt-1 underline">Excluir</button>
                </div>
            </div>
            <div class="mt-2 pt-2 border-t border-gray-100 text-xs text-gray-600">
                ${b.items.length} itens. 
                <button onclick="loadBudgetToEdit('${b.id}')" class="text-blue-600 font-bold ml-2">Carregar na Tela Inicial</button>
            </div>
        `;
        container.appendChild(card);
    });
};

window.deleteSavedBudget = (id) => {
    if(confirm('Excluir este orçamento do histórico?')) {
        state.savedBudgets = state.savedBudgets.filter(b => b.id !== id);
        saveData();
        renderSavedBudgets();
    }
};

window.loadBudgetToEdit = (id) => {
    const b = state.savedBudgets.find(item => item.id === id);
    if(b) {
        if(confirm('Isso vai substituir o que está na tela de orçamento atual. Continuar?')) {
            document.getElementById('client-name').value = b.client;
            document.getElementById('client-project').value = b.project;
            
            currentBudgetItems = b.items.map(savedItem => {
                let existingService = state.services.find(s => s.desc === savedItem.desc);
                if(!existingService) {
                    existingService = { id: Date.now() + Math.random(), desc: savedItem.desc, unit: savedItem.unit, value: savedItem.value };
                    state.services.push(existingService);
                }
                return { serviceId: existingService.id, qty: savedItem.qty };
            });
            
            saveData();
            renderServices();
            renderCurrentBudget();
            switchTab('orcamento');
        }
    }
};

const renderFinancials = () => {
    const list = document.getElementById('fin-list');
    list.innerHTML = '';
    
    let totalIn = 0;
    let totalOut = 0;

    state.financials.forEach((f, idx) => {
        const amount = Number(f.val) || 0;
        if(f.type === 'in') totalIn += amount;
        else totalOut += amount;

        const transactionDate = f.timestamp
            ? new Date(f.timestamp).toLocaleString('pt-BR')
            : formatDateForDisplay(f.date);
        const parties = [
            f.transferredFrom ? `De: ${escapeHTML(f.transferredFrom)}` : '',
            f.transferredTo ? `Para: ${escapeHTML(f.transferredTo)}` : ''
        ].filter(Boolean).join(' · ');
        const categoryLabels = {
            recebimentos: 'Recebimentos',
            material: 'Materiais',
            servico: 'Serviços / fornecedor',
            'pagamento-funcionario': 'Pagamento de funcionário',
            locacao: 'Locação',
            outros: 'Outros'
        };
        const transactionMeta = [
            f.category ? categoryLabels[f.category] || f.category : '',
            f.paymentMethod ? `Forma: ${f.paymentMethod}` : ''
        ].filter(Boolean).map(escapeHTML).join(' · ');
        const li = document.createElement('li');
        li.className = 'py-2 flex justify-between items-center gap-2';
        li.innerHTML = `
            <div class="flex items-center">
                <span class="mr-2 text-base">${f.type === 'in' ? '🟢' : '🔴'}</span>
                <div>
                    <span class="block font-medium text-gray-700">${escapeHTML(f.desc)}</span>
                    <span class="block text-[10px] text-gray-400">${escapeHTML(transactionDate)}</span>
                    ${parties ? `<span class="block text-[10px] text-gray-500">${parties}</span>` : ''}
                    ${transactionMeta ? `<span class="block text-[10px] text-gray-500">${transactionMeta}</span>` : ''}
                </div>
            </div>
            <div class="flex items-center shrink-0">
                <span class="font-bold mr-2 ${f.type === 'in' ? 'text-green-600' : 'text-red-600'}">
                    ${f.type === 'in' ? '+' : '-'} ${formatMoney(f.val)}
                </span>
                <div class="flex flex-col items-center">
                    ${f.proofPath ? `<button onclick="viewFinProof(${idx})" class="text-[10px] text-indigo-600 underline">Comprovante</button>` : ''}
                    <button onclick="deleteFin(${idx})" class="text-gray-300 hover:text-red-500">×</button>
                </div>
            </div>
        `;
        list.appendChild(li);
    });

    document.getElementById('fin-in').innerText = formatMoney(totalIn);
    document.getElementById('fin-out').innerText = formatMoney(totalOut);
    
    const bal = totalIn - totalOut;
    const balEl = document.getElementById('fin-balance');
    balEl.innerText = formatMoney(bal);
    balEl.className = `font-bold text-sm ${bal >= 0 ? 'text-blue-600' : 'text-red-600'}`;
};

const getPaymentsForWorker = (workerId) => state.financials
    .filter(item => item.type === 'out' && item.workerId === workerId);

const getWorkerTotals = (worker, fromDate = '', toDate = '') => {
    const inRange = (value) => {
        const date = toDateISO(value);
        return date && (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
    };
    const logs = state.workLogs.filter(item => item.workerId === worker.id && inRange(item.workDate || item.date));
    const vales = state.vales.filter(item => item.workerId === worker.id && inRange(item.date));
    const payments = getPaymentsForWorker(worker.id).filter(item => inRange(item.date || item.timestamp));
    const gross = logs.length * Number(worker.rate || 0);
    const advances = vales.reduce((total, item) => total + (Number(item.value) || 0), 0);
    const paid = payments.reduce((total, item) => total + (Number(item.val) || 0), 0);
    return { days: logs.length, gross, advances, paid, due: gross - advances - paid };
};

const getRentalTotals = (rental) => {
    const payments = state.financials.filter(item => item.type === 'out' && item.rentalId === rental.id);
    const paid = payments.reduce((total, item) => total + (Number(item.val) || 0), 0);
    const endDate = rental.returnedDate || getLocalDateISO();
    const days = rentalBillableDays(rental.startDate, endDate);
    return {
        days,
        accrued: days * (Number(rental.dailyRate) || 0),
        paid
    };
};

const getPurchaseTotals = (purchase) => {
    const payments = state.financials.filter(item => item.type === 'out' && item.purchaseId === purchase.id);
    const paid = payments.reduce((total, item) => total + (Number(item.val) || 0), 0);
    const actualCost = Number(purchase.actualCost) || 0;
    return {
        estimated: Number(purchase.estimatedCost) || 0,
        actual: actualCost,
        paid,
        pending: Math.max(0, actualCost - paid)
    };
};

const renderDashboard = () => {
    const work = getActiveWork();
    const today = getLocalDateISO();
    const dateInDays = (date, days) => {
        const [year, month, day] = date.split('-').map(Number);
        return getLocalDateISO(new Date(year, month - 1, day + days));
    };
    const totalIn = state.financials
        .filter(item => item.type === 'in')
        .reduce((total, item) => total + (Number(item.val) || 0), 0);
    const totalOut = state.financials
        .filter(item => item.type === 'out')
        .reduce((total, item) => total + (Number(item.val) || 0), 0);
    const totalBudgets = state.savedBudgets.reduce((total, budget) => total + (Number(budget.total) || 0), 0);
    const pendingPayroll = state.workers.reduce((total, worker) => total + Math.max(0, getWorkerTotals(worker).due), 0);
    const openTasks = state.tasks.filter(task => task.status !== 'completed').length;
    const pendingPurchases = state.purchases.filter(purchase => purchase.status !== 'received').length;
    const alerts = [];

    state.rentals.filter(rental => !rental.returnedDate && rental.expectedReturnDate)
        .forEach((rental) => {
            if(rental.expectedReturnDate < today) {
                alerts.push({ priority: 0, target: 'rental', text: `Devolução atrasada: ${rental.equipment} (prevista ${formatDateForDisplay(rental.expectedReturnDate)})` });
            } else if(rental.expectedReturnDate <= dateInDays(today, 3)) {
                alerts.push({ priority: 1, target: 'rental', text: `Devolução próxima: ${rental.equipment} (${formatDateForDisplay(rental.expectedReturnDate)})` });
            }
        });
    state.tasks.filter(task => task.status !== 'completed' && task.dueDate && task.dueDate < today)
        .forEach(task => alerts.push({ priority: 0, target: 'task', text: `Etapa atrasada: ${task.title} (prazo ${formatDateForDisplay(task.dueDate)})` }));
    state.purchases.filter(purchase => purchase.status !== 'received' && purchase.neededBy)
        .forEach((purchase) => {
            if(purchase.neededBy < today) {
                alerts.push({ priority: 0, target: 'purchase', text: `Compra atrasada: ${purchase.item} (necessária em ${formatDateForDisplay(purchase.neededBy)})` });
            } else if(purchase.neededBy <= dateInDays(today, 3)) {
                alerts.push({ priority: 1, target: 'purchase', text: `Compra próxima: ${purchase.item} (${formatDateForDisplay(purchase.neededBy)})` });
            }
        });
    state.workers.forEach((worker) => {
        const due = getWorkerTotals(worker).due;
        if(due > 0) alerts.push({ priority: 2, target: 'worker', text: `Pagamento pendente: ${worker.name} (${formatMoney(due)})` });
    });

    document.getElementById('dashboard-work-name').textContent =
        work.client ? `${work.name} · Cliente: ${work.client}` : work.name;
    document.getElementById('dashboard-in').textContent = formatMoney(totalIn);
    document.getElementById('dashboard-out').textContent = formatMoney(totalOut);
    document.getElementById('dashboard-balance').textContent = formatMoney(totalIn - totalOut);
    document.getElementById('dashboard-budgets').textContent = formatMoney(totalBudgets);

    const alertList = document.getElementById('dashboard-alerts');
    alertList.replaceChildren();
    alerts.sort((a, b) => a.priority - b.priority);
    if(alerts.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'text-xs text-gray-500';
        empty.textContent = 'Nenhum prazo próximo ou pagamento pendente.';
        alertList.appendChild(empty);
    } else {
        alerts.slice(0, 10).forEach((alert) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `w-full rounded p-2 text-left text-xs ${alert.priority === 0 ? 'bg-red-50 text-red-700' : alert.priority === 1 ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-800'}`;
            button.textContent = alert.text;
            button.addEventListener('click', () => {
                window.switchTab('gestao');
                const detailsId = alert.target === 'task' ? 'planning-details'
                    : alert.target === 'purchase' ? 'purchases-details' : '';
                if(detailsId) document.getElementById(detailsId).open = true;
                const destination = alert.target === 'task' ? 'planning-details'
                    : alert.target === 'purchase' ? 'purchases-details'
                        : alert.target === 'rental' ? 'rentals-list' : 'workers-list';
                document.getElementById(destination).scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
            alertList.appendChild(button);
        });
    }

    const status = document.createElement('p');
    status.className = 'mt-2 text-[10px] text-gray-500';
    status.textContent = `${openTasks} etapa(s) em aberto · ${pendingPurchases} compra(s) pendente(s) · ${formatMoney(pendingPayroll)} a pagar à equipe`;
    alertList.appendChild(status);
};

const escapeCSV = (value) => {
    let text = String(value == null ? '' : value);
    if(/^[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
};

const renderReports = () => {
    const fromInput = document.getElementById('report-from');
    const toInput = document.getElementById('report-to');
    if(!fromInput.value) {
        const today = new Date();
        fromInput.value = getLocalDateISO(new Date(today.getFullYear(), today.getMonth(), 1));
    }
    if(!toInput.value) toInput.value = getLocalDateISO();
    const fromDate = fromInput.value;
    const toDate = toInput.value;
    const report = document.getElementById('report-content');
    if(fromDate && toDate && fromDate > toDate) {
        report.innerHTML = '<p class="card p-3 text-sm text-red-600">A data inicial deve ser anterior à data final.</p>';
        return;
    }

    const inRange = (value) => {
        const date = toDateISO(value);
        return date && (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
    };
    const transactions = state.financials.filter(item => inRange(item.date || item.timestamp));
    const totalIn = transactions.filter(item => item.type === 'in')
        .reduce((total, item) => total + (Number(item.val) || 0), 0);
    const totalOut = transactions.filter(item => item.type === 'out')
        .reduce((total, item) => total + (Number(item.val) || 0), 0);
    const categories = new Map();
    transactions.forEach((item) => {
        const label = item.category || (item.type === 'in' ? 'Recebimentos' : 'Outros pagamentos');
        const row = categories.get(label) || { in: 0, out: 0 };
        row[item.type] += Number(item.val) || 0;
        categories.set(label, row);
    });
    const monthly = new Map();
    transactions.forEach((item) => {
        const month = toDateISO(item.date || item.timestamp).slice(0, 7);
        if(!month) return;
        const row = monthly.get(month) || { in: 0, out: 0 };
        row[item.type] += Number(item.val) || 0;
        monthly.set(month, row);
    });

    const workers = state.workers.map(worker => ({ worker, totals: getWorkerTotals(worker, fromDate, toDate) }));
    const rentals = state.rentals.filter(item => inRange(item.startDate)
        || state.financials.some(payment => payment.rentalId === item.id && inRange(payment.date || payment.timestamp)));
    const rentalEstimate = rentals.reduce((total, rental) => total + getRentalTotals(rental).accrued, 0);
    const purchases = state.purchases.filter(item => (item.neededBy && inRange(item.neededBy))
        || (item.purchasedAt && inRange(item.purchasedAt))
        || state.financials.some(payment => payment.purchaseId === item.id && inRange(payment.date || payment.timestamp)));
    const purchaseTotals = purchases.reduce((totals, purchase) => {
        const values = getPurchaseTotals(purchase);
        totals.estimated += values.estimated;
        totals.actual += values.actual;
        totals.paid += values.paid;
        totals.pending += values.pending;
        return totals;
    }, { estimated: 0, actual: 0, paid: 0, pending: 0 });
    const categoryRows = Array.from(categories.entries()).map(([label, totals]) => `
        <tr class="border-t">
            <td class="py-2">${escapeHTML(label)}</td>
            <td class="py-2 text-right text-green-700">${formatMoney(totals.in)}</td>
            <td class="py-2 text-right text-red-700">${formatMoney(totals.out)}</td>
        </tr>`).join('');
    const monthlyRows = Array.from(monthly.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([month, totals]) => {
        const [year, monthNumber] = month.split('-').map(Number);
        const label = new Date(year, monthNumber - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
        return `<tr class="border-t"><td class="py-2">${escapeHTML(label)}</td><td class="py-2 text-right text-green-700">${formatMoney(totals.in)}</td><td class="py-2 text-right text-red-700">${formatMoney(totals.out)}</td></tr>`;
    }).join('');
    const workerRows = workers.map(({ worker, totals }) => `
        <tr class="border-t">
            <td class="py-2">${escapeHTML(worker.name)}</td>
            <td class="py-2 text-right">${totals.days}</td>
            <td class="py-2 text-right">${formatMoney(totals.gross)}</td>
            <td class="py-2 text-right">${formatMoney(totals.advances)}</td>
            <td class="py-2 text-right">${formatMoney(totals.paid)}</td>
            <td class="py-2 text-right font-bold">${formatMoney(totals.due)}</td>
        </tr>`).join('');

    report.innerHTML = `
        <div class="card p-4">
            <h3 class="font-bold text-gray-800 mb-3">Fluxo de caixa (${formatDateForDisplay(fromDate)} – ${formatDateForDisplay(toDate)})</h3>
            <div class="grid grid-cols-3 gap-2 text-center">
                <div class="rounded bg-green-50 p-2"><span class="block text-[10px] text-gray-500">Entradas</span><strong class="text-xs text-green-700">${formatMoney(totalIn)}</strong></div>
                <div class="rounded bg-red-50 p-2"><span class="block text-[10px] text-gray-500">Saídas</span><strong class="text-xs text-red-700">${formatMoney(totalOut)}</strong></div>
                <div class="rounded bg-gray-100 p-2"><span class="block text-[10px] text-gray-500">Saldo</span><strong class="text-xs">${formatMoney(totalIn - totalOut)}</strong></div>
            </div>
            <h4 class="mt-4 text-sm font-bold">Por categoria</h4>
            <div class="overflow-x-auto"><table class="mt-1 w-full text-xs"><thead><tr class="text-gray-500"><th class="py-1 text-left">Categoria</th><th class="py-1 text-right">Entradas</th><th class="py-1 text-right">Saídas</th></tr></thead><tbody>${categoryRows || '<tr><td colspan="3" class="py-2 text-gray-400">Sem movimentações no período.</td></tr>'}</tbody></table></div>
            <h4 class="mt-4 text-sm font-bold">Por mês</h4>
            <div class="overflow-x-auto"><table class="mt-1 w-full text-xs"><thead><tr class="text-gray-500"><th class="py-1 text-left">Mês</th><th class="py-1 text-right">Entradas</th><th class="py-1 text-right">Saídas</th></tr></thead><tbody>${monthlyRows || '<tr><td colspan="3" class="py-2 text-gray-400">Sem movimentações no período.</td></tr>'}</tbody></table></div>
        </div>
        <div class="card p-4">
            <h3 class="font-bold text-gray-800 mb-2">Funcionários no período</h3>
            <p class="mb-2 text-[10px] text-gray-500">O saldo a pagar considera diárias registradas menos vales e pagamentos lançados.</p>
            <div class="overflow-x-auto"><table class="w-full text-[10px]"><thead><tr class="text-gray-500"><th class="py-1 text-left">Nome</th><th class="py-1 text-right">Dias</th><th class="py-1 text-right">Bruto</th><th class="py-1 text-right">Vales</th><th class="py-1 text-right">Pago</th><th class="py-1 text-right">Pendente</th></tr></thead><tbody>${workerRows || '<tr><td colspan="6" class="py-2 text-gray-400">Nenhum funcionário cadastrado.</td></tr>'}</tbody></table></div>
        </div>
        <div class="card p-4">
            <h3 class="font-bold text-gray-800">Locações com retirada ou pagamento no período</h3>
            <p class="mt-2 text-sm">Custo estimado acumulado: <strong>${formatMoney(rentalEstimate)}</strong></p>
            <p class="text-[10px] text-gray-500">Estimativa pela diferença entre as datas, com mínimo de uma diária; não representa necessariamente o valor já pago.</p>
            <ul class="mt-2 divide-y text-xs">${rentals.map(rental => {
                const totals = getRentalTotals(rental);
                const paidInRange = state.financials.filter(payment => payment.rentalId === rental.id && inRange(payment.date || payment.timestamp))
                    .reduce((total, payment) => total + (Number(payment.val) || 0), 0);
                return `<li class="py-2 flex justify-between gap-2"><span>${escapeHTML(rental.equipment)} · ${totals.days} diária(s) · Pago no período: ${formatMoney(paidInRange)}</span><strong>${formatMoney(totals.accrued)}</strong></li>`;
            }).join('') || '<li class="py-2 text-gray-400">Nenhuma locação iniciada no período.</li>'}</ul>
        </div>
        <div class="card p-4">
            <h3 class="font-bold text-gray-800">Compras de materiais</h3>
            <div class="mt-2 grid grid-cols-2 gap-2 text-xs">
                <p>Previsto: <strong>${formatMoney(purchaseTotals.estimated)}</strong></p>
                <p>Custo real: <strong>${formatMoney(purchaseTotals.actual)}</strong></p>
                <p>Pago: <strong>${formatMoney(purchaseTotals.paid)}</strong></p>
                <p>Pendente: <strong>${formatMoney(purchaseTotals.pending)}</strong></p>
            </div>
            <ul class="mt-2 divide-y text-xs">${purchases.map(purchase => {
                const values = getPurchaseTotals(purchase);
                return `<li class="py-2 flex justify-between gap-2"><span>${escapeHTML(purchase.item)} · ${escapeHTML(purchase.status || 'planned')}</span><span>${formatMoney(values.actual)} · pago ${formatMoney(values.paid)}</span></li>`;
            }).join('') || '<li class="py-2 text-gray-400">Nenhuma compra no período.</li>'}</ul>
        </div>`;
};

document.getElementById('report-from').addEventListener('change', renderReports);
document.getElementById('report-to').addEventListener('change', renderReports);
document.getElementById('btn-export-report').addEventListener('click', () => {
    const fromDate = document.getElementById('report-from').value;
    const toDate = document.getElementById('report-to').value;
    if(fromDate && toDate && fromDate > toDate) return alert('A data inicial deve ser anterior à data final.');
    const inRange = (value) => {
        const date = toDateISO(value);
        return date && (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
    };
    const rows = [['Tipo', 'Data', 'Descrição', 'Categoria', 'Valor (R$)']];
    state.financials.filter(item => inRange(item.date || item.timestamp)).forEach((item) => {
        rows.push([
            item.type === 'in' ? 'Entrada' : 'Saída',
            formatDateForDisplay(item.date || item.timestamp),
            item.desc,
            item.category || '',
            (Number(item.val) || 0).toFixed(2).replace('.', ',')
        ]);
    });
    state.workers.forEach((worker) => {
        const totals = getWorkerTotals(worker, fromDate, toDate);
        rows.push([
            'Resumo funcionário',
            `${fromDate} a ${toDate}`,
            `${worker.name} - ${totals.days} diária(s); bruto ${totals.gross.toFixed(2)}; vales ${totals.advances.toFixed(2)}; pago ${totals.paid.toFixed(2)}`,
            'Pendente de pagamento',
            totals.due.toFixed(2).replace('.', ',')
        ]);
    });
    state.rentals.filter(item => inRange(item.startDate)
        || state.financials.some(payment => payment.rentalId === item.id && inRange(payment.date || payment.timestamp)))
        .forEach((rental) => {
        const totals = getRentalTotals(rental);
        const paidInRange = state.financials.filter(payment => payment.rentalId === rental.id && inRange(payment.date || payment.timestamp))
            .reduce((total, payment) => total + (Number(payment.val) || 0), 0);
        rows.push([
            'Estimativa locação',
            rental.startDate,
            `${rental.equipment} - ${totals.days} diária(s); pago no período ${paidInRange.toFixed(2)}`,
            rental.supplier,
            totals.accrued.toFixed(2).replace('.', ',')
        ]);
    });
    state.purchases.filter(item => (item.neededBy && inRange(item.neededBy))
        || (item.purchasedAt && inRange(item.purchasedAt))
        || state.financials.some(payment => payment.purchaseId === item.id && inRange(payment.date || payment.timestamp)))
        .forEach((purchase) => {
            const totals = getPurchaseTotals(purchase);
            rows.push([
                'Compra de material',
                purchase.neededBy || purchase.purchasedAt || '',
                `${purchase.item} - ${purchase.quantity} ${purchase.unit}; previsto ${totals.estimated.toFixed(2)}; real ${totals.actual.toFixed(2)}; pago ${totals.paid.toFixed(2)}`,
                purchase.supplier || purchase.status || 'Planejada',
                totals.pending.toFixed(2).replace('.', ',')
            ]);
        });
    const csv = `\uFEFF${rows.map(row => row.map(escapeCSV).join(';')).join('\r\n')}`;
    downloadFile(new File([csv], `relatorio-${fromDate || 'inicio'}-${toDate || 'hoje'}.csv`, { type: 'text/csv;charset=utf-8' }));
});

const getEvidenceMimeType = (file) => {
    if(!file || file.size <= 0 || file.size > MAX_EVIDENCE_FILE_SIZE) {
        throw new Error('Selecione uma foto ou vídeo válido de até 50 MB.');
    }
    const extension = file.name.split('.').pop().toLowerCase();
    const mimeTypes = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
        mp4: 'video/mp4',
        mov: 'video/quicktime',
        webm: 'video/webm'
    };
    const mimeType = mimeTypes[extension];
    if(!mimeType || (file.type && file.type !== mimeType)) {
        throw new Error('Formato não permitido. Use JPG, PNG, WebP, MP4, MOV ou WebM.');
    }
    return mimeType;
};

const renderEvidence = async () => {
    const list = document.getElementById('evidence-list');
    const serviceSelect = document.getElementById('evidence-service');
    if(!list || !serviceSelect) return;
    const activeWorkId = getActiveWork().id;
    const selectedService = serviceSelect.value;
    const workerSelect = document.getElementById('evidence-worker');
    const selectedWorker = workerSelect.value;
    const taskSelect = document.getElementById('evidence-task');
    const selectedTask = taskSelect.value;
    const filterService = document.getElementById('evidence-filter-service');
    const filterWorker = document.getElementById('evidence-filter-worker');
    const filterServiceValue = filterService.value;
    const filterWorkerValue = filterWorker.value;
    const compareSelect = document.getElementById('evidence-compare');
    const selectedComparison = compareSelect.value;
    const serviceOptions = state.services.map(service => `<option value="${escapeHTML(service.desc)}">${escapeHTML(service.desc)}</option>`).join('');
    serviceSelect.innerHTML = '<option value="outro">Outro serviço</option>' + serviceOptions;
    if(state.services.some(service => service.desc === selectedService)) serviceSelect.value = selectedService;
    workerSelect.innerHTML = '<option value="">Sem responsável</option>' +
        state.workers.map(worker => `<option value="${escapeHTML(worker.id)}">${escapeHTML(worker.name)}</option>`).join('');
    if(state.workers.some(worker => worker.id === selectedWorker)) workerSelect.value = selectedWorker;
    taskSelect.innerHTML = '<option value="">Sem etapa</option>' +
        state.tasks.map(task => `<option value="${escapeHTML(task.id)}">${escapeHTML(task.title)}</option>`).join('');
    if(state.tasks.some(task => task.id === selectedTask)) taskSelect.value = selectedTask;
    filterService.innerHTML = '<option value="">Todos os serviços</option>' + serviceOptions;
    if(state.services.some(service => service.desc === filterServiceValue)) filterService.value = filterServiceValue;
    filterWorker.innerHTML = '<option value="">Todos os funcionários</option>' +
        state.workers.map(worker => `<option value="${escapeHTML(worker.id)}">${escapeHTML(worker.name)}</option>`).join('');
    if(state.workers.some(worker => worker.id === filterWorkerValue)) filterWorker.value = filterWorkerValue;
    const comparableEntries = state.evidence.filter(entry => entry.service === serviceSelect.value);
    compareSelect.innerHTML = '<option value="">Não comparar</option>' + comparableEntries
        .map(entry => `<option value="${escapeHTML(entry.id)}">${escapeHTML(entry.title)} · ${formatDateForDisplay(entry.date)}</option>`)
        .join('');
    if(comparableEntries.some(entry => entry.id === selectedComparison)) compareSelect.value = selectedComparison;
    if(!document.getElementById('evidence-date').value) {
        document.getElementById('evidence-date').value = getLocalDateISO();
    }

    const filterFrom = document.getElementById('evidence-filter-from').value;
    const filterTo = document.getElementById('evidence-filter-to').value;
    if(filterFrom && filterTo && filterFrom > filterTo) {
        list.innerHTML = '<p class="card p-3 text-xs text-red-600">A data inicial deve ser anterior à final.</p>';
        return;
    }
    const entries = [...state.evidence]
        .filter(entry => (!filterService.value || entry.service === filterService.value)
            && (!filterWorker.value || entry.workerId === filterWorker.value)
            && (!filterFrom || toDateISO(entry.date) >= filterFrom)
            && (!filterTo || toDateISO(entry.date) <= filterTo))
        .sort((a, b) => toDateISO(b.date).localeCompare(toDateISO(a.date)));
    document.getElementById('client-report-selection-count').textContent =
        `${state.evidence.filter(entry => entry.includeInClientReport).length} registro(s) selecionado(s) para o PDF`;
    list.innerHTML = '';
    if(entries.length === 0) {
        list.innerHTML = '<p class="card p-4 text-center text-sm text-gray-400">Ainda não há registros visuais nesta obra.</p>';
        return;
    }

    for(const entry of entries) {
        const card = document.createElement('article');
        card.className = 'card overflow-hidden';
        const content = document.createElement('div');
        content.className = 'p-3';
        const heading = document.createElement('div');
        heading.className = 'flex justify-between gap-2';
        const text = document.createElement('div');
        const title = document.createElement('h4');
        title.className = 'font-bold text-sm';
        title.textContent = entry.title;
        const meta = document.createElement('p');
        meta.className = 'text-[10px] text-teal-700';
        const phaseLabels = { registro: 'Registro', antes: 'Antes', durante: 'Durante', depois: 'Depois' };
        const workerName = state.workers.find(worker => worker.id === entry.workerId)?.name;
        const taskTitle = state.tasks.find(task => task.id === entry.taskId)?.title;
        meta.textContent = `${entry.service || 'Outro serviço'} · ${phaseLabels[entry.phase] || 'Registro'} · ${formatDateForDisplay(entry.date)}${workerName ? ` · ${workerName}` : ''}${taskTitle ? ` · Etapa: ${taskTitle}` : ''}`;
        text.append(title, meta);
        const removeButton = document.createElement('button');
        removeButton.type = 'button';
        removeButton.className = 'text-xs text-red-500 underline';
        removeButton.textContent = 'Excluir';
        removeButton.addEventListener('click', () => { void deleteEvidence(entry.id); });
        heading.append(text, removeButton);
        content.appendChild(heading);
        const clientLabel = document.createElement('label');
        clientLabel.className = 'mt-2 flex items-center gap-2 text-[10px] text-gray-600';
        const clientCheckbox = document.createElement('input');
        clientCheckbox.type = 'checkbox';
        clientCheckbox.checked = Boolean(entry.includeInClientReport);
        clientCheckbox.addEventListener('change', () => {
            entry.includeInClientReport = clientCheckbox.checked;
            saveData();
            document.getElementById('client-report-selection-count').textContent =
                `${state.evidence.filter(item => item.includeInClientReport).length} registro(s) selecionado(s) para o PDF`;
        });
        clientLabel.append(clientCheckbox, document.createTextNode('Incluir no relatório do cliente'));
        content.appendChild(clientLabel);
        if(entry.description) {
            const description = document.createElement('p');
            description.className = 'mt-2 whitespace-pre-wrap text-xs text-gray-600';
            description.textContent = entry.description;
            content.appendChild(description);
        }

        if(entry.path && supabaseClient && currentUser) {
            const { data, error } = await supabaseClient.storage
                .from(EVIDENCE_BUCKET)
                .createSignedUrl(entry.path, 3600);
            if(activeWorkId !== getActiveWork().id) return;
            if(error) {
                const errorText = document.createElement('p');
                errorText.className = 'mt-2 text-xs text-red-600';
                errorText.textContent = `Não foi possível carregar a mídia: ${error.message}`;
                content.appendChild(errorText);
            } else if(entry.comparisonId
                && entry.mimeType && entry.mimeType.startsWith('image/')
                && state.evidence.some(item => item.id === entry.comparisonId
                    && item.path && item.mimeType && item.mimeType.startsWith('image/'))) {
                const comparison = state.evidence.find(item => item.id === entry.comparisonId);
                if(comparison) {
                    const { data: previousData, error: previousError } = await supabaseClient.storage
                        .from(EVIDENCE_BUCKET)
                        .createSignedUrl(comparison.path, 300);
                    if(activeWorkId !== getActiveWork().id) return;
                    if(!previousError) {
                        const comparisonGrid = document.createElement('div');
                        comparisonGrid.className = 'grid grid-cols-2 gap-1 bg-gray-100';
                        [
                            { url: previousData.signedUrl, label: `Antes · ${comparison.title}` },
                            { url: data.signedUrl, label: `Depois · ${entry.title}` }
                        ].forEach((item) => {
                            const figure = document.createElement('figure');
                            const image = document.createElement('img');
                            image.src = item.url;
                            image.alt = item.label;
                            image.loading = 'lazy';
                            image.className = 'h-40 w-full object-contain';
                            const caption = document.createElement('figcaption');
                            caption.className = 'truncate px-1 pb-1 text-center text-[9px] text-gray-600';
                            caption.textContent = item.label;
                            figure.append(image, caption);
                            comparisonGrid.appendChild(figure);
                        });
                        card.appendChild(comparisonGrid);
                    } else {
                        const errorText = document.createElement('p');
                        errorText.className = 'mt-2 text-xs text-red-600';
                        errorText.textContent = `Não foi possível carregar a comparação: ${previousError.message}`;
                        content.appendChild(errorText);
                        const image = document.createElement('img');
                        image.src = data.signedUrl;
                        image.alt = entry.title;
                        image.loading = 'lazy';
                        image.className = 'w-full max-h-80 object-contain bg-gray-100';
                        card.appendChild(image);
                    }
                }
            } else if(entry.mimeType && entry.mimeType.startsWith('video/')) {
                const video = document.createElement('video');
                video.src = data.signedUrl;
                video.controls = true;
                video.preload = 'metadata';
                video.className = 'w-full max-h-80 bg-black';
                card.appendChild(video);
            } else {
                const image = document.createElement('img');
                image.src = data.signedUrl;
                image.alt = entry.title;
                image.loading = 'lazy';
                image.className = 'w-full max-h-80 object-contain bg-gray-100';
                card.appendChild(image);
            }
        } else {
            const mediaNote = document.createElement('p');
            mediaNote.className = 'mt-2 text-xs text-gray-400';
            mediaNote.textContent = 'Entre na conta para visualizar a mídia privada.';
            content.appendChild(mediaNote);
        }
        card.appendChild(content);
        list.appendChild(card);
    }
};

document.getElementById('form-add-evidence').addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = document.getElementById('evidence-file').files[0];
    const status = document.getElementById('evidence-status');
    const button = document.getElementById('btn-save-evidence');
    let uploadedPath = '';
    let evidenceId = '';
    try {
        const mimeType = getEvidenceMimeType(file);
        if(!supabaseClient || !currentUser) throw new Error('Entre na conta Supabase para armazenar fotos e vídeos com segurança.');
        const title = document.getElementById('evidence-title').value.trim();
        const date = document.getElementById('evidence-date').value;
        if(!title || !isValidDateISO(date)) throw new Error('Informe um título e uma data válida do serviço.');
        button.disabled = true;
        status.textContent = 'Enviando mídia para o armazenamento privado...';
        evidenceId = getID();
        const extension = file.name.split('.').pop().toLowerCase();
        uploadedPath = `${currentUser.id}/${getActiveWork().id}/${evidenceId}/evidencia.${extension}`;
        const { error: uploadError } = await supabaseClient.storage
            .from(EVIDENCE_BUCKET)
            .upload(uploadedPath, file, { contentType: mimeType, upsert: false });
        if(uploadError) throw uploadError;

        state.evidence.unshift({
            id: evidenceId,
            title,
            service: document.getElementById('evidence-service').value,
            workerId: document.getElementById('evidence-worker').value,
            taskId: document.getElementById('evidence-task').value,
            phase: document.getElementById('evidence-phase').value,
            comparisonId: document.getElementById('evidence-compare').value,
            description: document.getElementById('evidence-description').value.trim(),
            date,
            path: uploadedPath,
            mimeType,
            fileName: file.name,
            createdAt: new Date().toISOString()
        });
        await saveDataAndWait();
        event.target.reset();
        document.getElementById('evidence-date').value = getLocalDateISO();
        status.textContent = 'Registro salvo.';
        if(!document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();
    } catch(error) {
        if(evidenceId) state.evidence = state.evidence.filter(item => item.id !== evidenceId);
        if(evidenceId) persistLocalData();
        if(uploadedPath) {
            try {
                const { error: cleanupError } = await supabaseClient.storage.from(EVIDENCE_BUCKET).remove([uploadedPath]);
                if(cleanupError) throw cleanupError;
            } catch(cleanupError) {
                console.error('Não foi possível remover uma mídia não salva:', cleanupError);
            }
        }
        console.error('Falha ao salvar registro visual:', error);
        status.textContent = `Não foi possível salvar: ${error.message || 'erro desconhecido'}.`;
        status.classList.add('text-red-600');
    } finally {
        button.disabled = false;
    }
});

document.getElementById('evidence-service').addEventListener('change', () => { void renderEvidence(); });
['evidence-filter-service', 'evidence-filter-worker', 'evidence-filter-from', 'evidence-filter-to']
    .forEach(id => document.getElementById(id).addEventListener('change', () => { void renderEvidence(); }));

window.generateClientReport = async () => {
    const selected = state.evidence.filter(entry => entry.includeInClientReport);
    if(selected.length === 0) return alert('Selecione pelo menos uma foto ou vídeo no diário da obra.');
    if(!supabaseClient || !currentUser) return alert('Entre na conta Supabase para gerar o relatório com as mídias privadas.');

    const printView = document.getElementById('client-report-print');
    const button = document.getElementById('btn-client-report');
    if(button) button.disabled = true;
    try {
        const photoEntries = [];
        const videoEntries = [];
        for(const entry of selected) {
            if(entry.mimeType && entry.mimeType.startsWith('video/')) {
                videoEntries.push(entry);
                continue;
            }
            const { data, error } = await supabaseClient.storage
                .from(EVIDENCE_BUCKET)
                .createSignedUrl(entry.path, 3600);
            if(error) throw error;
            photoEntries.push({ entry, url: data.signedUrl });
        }

        const activeWork = getActiveWork();
        const statusLabels = { pending: 'Pendente', in_progress: 'Em andamento', completed: 'Concluída' };
        const progress = state.tasks.map(task => `
            <li><strong>${escapeHTML(task.title)}</strong> — ${statusLabels[task.status] || 'Pendente'}${task.dueDate ? ` · Prazo: ${formatDateForDisplay(task.dueDate)}` : ''}</li>
        `).join('');
        const photos = photoEntries.map(({ entry, url }) => `
            <article class="photo">
                <h3>${escapeHTML(entry.title)}</h3>
                <p>${escapeHTML(entry.service || 'Outro serviço')} · ${formatDateForDisplay(entry.date)}</p>
                ${entry.description ? `<p>${escapeHTML(entry.description)}</p>` : ''}
                <img src="${escapeHTML(url)}" alt="${escapeHTML(entry.title)}">
            </article>
        `).join('');
        const videos = videoEntries.map(entry => `
            <li>${escapeHTML(entry.title)} — vídeo registrado em ${formatDateForDisplay(entry.date)} (arquivo não incorporado ao PDF)</li>
        `).join('');

        printView.innerHTML = `
            <div class="client-report-header">
                <h1>Relatório de progresso</h1>
                <h2>${escapeHTML(activeWork.name)}</h2>
                ${activeWork.client ? `<p>Cliente: ${escapeHTML(activeWork.client)}</p>` : ''}
                <p>Gerado em ${formatDateForDisplay(getLocalDateISO())}</p>
            </div>
            <section>
                <h2>Etapas da obra</h2>
                <ul>${progress || '<li>Etapas ainda não cadastradas.</li>'}</ul>
            </section>
            <section>
                <h2>Registros visuais selecionados</h2>
                ${photos || '<p>Nenhuma foto selecionada.</p>'}
                ${videos ? `<h3>Vídeos registrados</h3><ul>${videos}</ul>` : ''}
            </section>`;

        printView.classList.remove('hidden');
        document.body.classList.add('printing-client-report');
        await Promise.all(Array.from(printView.querySelectorAll('img')).map(image =>
            image.decode().catch((error) => {
                throw new Error(`Não foi possível carregar a foto "${image.alt}" para o relatório: ${error.message}`);
            })
        ));
        window.print();
    } catch(error) {
        console.error('Não foi possível gerar o relatório do cliente:', error);
        alert(`Não foi possível gerar o relatório: ${error.message || 'erro desconhecido'}.`);
    } finally {
        document.body.classList.remove('printing-client-report');
        printView.classList.add('hidden');
        printView.replaceChildren();
        if(button) button.disabled = false;
    }
};

window.deleteEvidence = async (id) => {
    const entry = state.evidence.find(item => item.id === id);
    if(!entry || !confirm('Excluir este registro visual e seu arquivo?')) return;
    if(entry.path && (!supabaseClient || !currentUser)) return alert('Entre na conta para excluir a mídia privada.');
    const original = state.evidence;
    state.evidence = state.evidence
        .filter(item => item.id !== id)
        .map(item => item.comparisonId === id ? { ...item, comparisonId: '' } : item);
    try {
        if(supabaseClient && currentUser) await saveDataAndWait();
        else saveData();
    } catch(error) {
        state.evidence = original;
        persistLocalData();
        if(!document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();
        return alert(`Não foi possível excluir o registro: ${error.message || 'erro desconhecido'}.`);
    }
    if(entry.path) {
        try {
            await removeEvidenceFiles([entry.path]);
        } catch(error) {
            console.error('O registro foi removido, mas o arquivo não pôde ser excluído:', error);
            alert(`O registro foi removido, mas o arquivo ficou no Storage: ${error.message || 'erro desconhecido'}.`);
        }
    }
    if(!document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();
};

const setReceiptMessage = (message, isError = false) => {
    const status = document.getElementById('proof-ocr-status');
    status.textContent = message;
    status.classList.toggle('text-red-600', isError);
    status.classList.toggle('text-gray-500', !isError);
};

const resetReceiptReview = () => {
    document.getElementById('proof-from').value = '';
    document.getElementById('proof-to').value = '';
    document.getElementById('proof-value').value = '';
    document.getElementById('proof-timestamp').value = '';
    document.getElementById('proof-description').value = '';
    document.getElementById('proof-review').classList.add('hidden');
};

document.getElementById('proof-file').addEventListener('change', (event) => {
    const file = event.target.files[0];
    const readButton = document.getElementById('btn-read-proof');
    const manualButton = document.getElementById('btn-manual-proof');
    resetReceiptReview();
    setReceiptMessage('');
    readButton.disabled = !file;
    manualButton.disabled = !file;
    if(!file) return;

    try {
        getReceiptMimeType(file);
        document.getElementById('proof-review').classList.remove('hidden');
        setReceiptMessage('Use “Ler comprovante” para preencher os campos, ou preencha manualmente.');
    } catch(error) {
        readButton.disabled = true;
        manualButton.disabled = true;
        setReceiptMessage(error.message, true);
    }
});

document.getElementById('btn-manual-proof').addEventListener('click', () => {
    document.getElementById('proof-review').classList.remove('hidden');
    setReceiptMessage('Preencha os dados conferindo o comprovante.');
});

document.getElementById('btn-read-proof').addEventListener('click', async () => {
    const file = document.getElementById('proof-file').files[0];
    if(!file) return;

    const readButton = document.getElementById('btn-read-proof');
    const manualButton = document.getElementById('btn-manual-proof');
    readButton.disabled = true;
    manualButton.disabled = true;
    setReceiptMessage('Preparando leitura local do comprovante...');

    try {
        const text = await readReceiptFile(file, setReceiptMessage);
        const fields = extractReceiptFields(text);
        document.getElementById('proof-from').value = fields.from;
        document.getElementById('proof-to').value = fields.to;
        document.getElementById('proof-value').value = fields.value;
        document.getElementById('proof-timestamp').value = fields.timestamp;
        document.getElementById('proof-review').classList.remove('hidden');
        setReceiptMessage(text.trim()
            ? 'Leitura concluída. Confira os nomes, o valor e a data/hora; o OCR pode errar.'
            : 'Não foi possível reconhecer texto. Preencha os campos manualmente.');
    } catch(error) {
        console.error('Falha ao ler o comprovante:', error);
        document.getElementById('proof-review').classList.remove('hidden');
        setReceiptMessage(`${error.message || 'Falha ao ler o comprovante.'} Você ainda pode preencher os campos manualmente.`, true);
    } finally {
        readButton.disabled = false;
        manualButton.disabled = false;
    }
});

document.getElementById('form-add-proof').addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = document.getElementById('proof-file').files[0];
    const type = document.getElementById('proof-type').value;
    const description = document.getElementById('proof-description').value.trim();
    const value = Number(document.getElementById('proof-value').value);
    const localDate = document.getElementById('proof-timestamp').value;
    const timestamp = new Date(localDate);
    const saveButton = document.getElementById('btn-save-proof');
    let uploadedPath = '';
    let transactionId = '';

    if(!supabaseClient || !currentUser) {
        setReceiptMessage('Entre na sua conta Supabase antes de salvar um comprovante.', true);
        return;
    }

    try {
        const mimeType = getReceiptMimeType(file);
        if(type !== 'in' && type !== 'out') throw new Error('Selecione recebimento ou pagamento.');
        if(!description || !Number.isFinite(value) || value <= 0 || Number.isNaN(timestamp.getTime())) {
            throw new Error('Confira a descrição, o valor e a data/hora.');
        }

        saveButton.disabled = true;
        setReceiptMessage('Enviando o comprovante para sua área privada...');
        transactionId = getID();
        const extension = mimeType === 'application/pdf'
            ? 'pdf'
            : mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
        uploadedPath = `${currentUser.id}/${getActiveWork().id}/${transactionId}/comprovante.${extension}`;
        const { error: uploadError } = await supabaseClient
            .storage
            .from(PAYMENT_BUCKET)
            .upload(uploadedPath, file, { contentType: mimeType, upsert: false });
        if(uploadError) throw uploadError;

        state.financials.unshift({
            id: transactionId,
            type,
            desc: description,
            val: value,
            date: timestamp.toLocaleDateString('pt-BR'),
            timestamp: timestamp.toISOString(),
            category: type === 'in' ? 'recebimentos' : 'outros',
            transferredFrom: document.getElementById('proof-from').value.trim(),
            transferredTo: document.getElementById('proof-to').value.trim(),
            proofPath: uploadedPath
        });
        await saveDataAndWait();

        renderFinancials();
        renderReports();
        event.target.reset();
        resetReceiptReview();
        document.getElementById('btn-read-proof').disabled = true;
        document.getElementById('btn-manual-proof').disabled = true;
        setReceiptMessage('Comprovante e lançamento salvos.');
    } catch(error) {
        console.error('Falha ao salvar o comprovante:', error);
        if(transactionId) state.financials = state.financials.filter(item => item.id !== transactionId);
        if(transactionId) persistLocalData();
        let cleanupMessage = '';
        if(uploadedPath) {
            try {
                const { error: cleanupError } = await supabaseClient.storage.from(PAYMENT_BUCKET).remove([uploadedPath]);
                if(cleanupError) throw cleanupError;
            } catch(cleanupError) {
                console.error('Não foi possível remover um upload incompleto:', cleanupError);
                cleanupMessage = ' O arquivo foi enviado, mas a limpeza automática falhou; tente novamente mais tarde.';
            }
        }
        renderFinancials();
        setReceiptMessage(`Não foi possível salvar o comprovante: ${error.message || 'erro desconhecido'}.${cleanupMessage}`, true);
    } finally {
        saveButton.disabled = false;
    }
});

window.viewFinProof = async (index) => {
    const transaction = state.financials[index];
    if(!transaction || !transaction.proofPath || !supabaseClient) return;
    const proofWindow = window.open('about:blank', '_blank');
    if(!proofWindow) {
        alert('Permita a abertura de janelas para visualizar o comprovante.');
        return;
    }
    proofWindow.opener = null;

    try {
        const { data, error } = await supabaseClient
            .storage
            .from(PAYMENT_BUCKET)
            .createSignedUrl(transaction.proofPath, 60);
        if(error) throw error;
        proofWindow.location.replace(data.signedUrl);
    } catch(error) {
        proofWindow.close();
        console.error('Falha ao abrir o comprovante:', error);
        alert(`Não foi possível abrir o comprovante: ${error.message || 'erro desconhecido'}.`);
    }
};

document.getElementById('form-add-fin').addEventListener('submit', (e) => {
    e.preventDefault();
    const type = document.getElementById('fin-type').value;
    const desc = document.getElementById('fin-desc').value.trim();
    const val = parseFloat(document.getElementById('fin-val').value);
    const category = document.getElementById('fin-category').value;

    if(!desc || (type !== 'in' && type !== 'out') || !Number.isFinite(val) || val <= 0) {
        return alert('Informe tipo, descrição e valor válido maior que zero.');
    }
    
    state.financials.unshift({
        id: getID(),
        type,
        desc,
        val,
        category,
        date: getLocalDateISO(),
        timestamp: new Date().toISOString()
    });
    saveData();
    renderFinancials();
    renderReports();
    document.getElementById('fin-desc').value = '';
    document.getElementById('fin-val').value = '';
});

window.deleteFin = async (idx) => {
    if(confirm('Apagar registro?')) {
        const transaction = state.financials[idx];
        if(!transaction) return;
        if(transaction.proofPath && (!supabaseClient || !currentUser)) {
            return alert('Conecte-se à conta para excluir um lançamento com comprovante.');
        }

        state.financials = state.financials.filter(item => item.id !== transaction.id);
        if(supabaseClient && currentUser) {
            try {
                await saveDataAndWait();
            } catch(error) {
                state.financials.splice(idx, 0, transaction);
                persistLocalData();
                renderFinancials();
                return alert(`Não foi possível excluir o lançamento: ${error.message || 'erro desconhecido'}.`);
            }
        } else {
            saveData();
        }

        if(transaction.proofPath) {
            try {
                await removeReceiptFiles([transaction.proofPath]);
            } catch(error) {
                console.error('Falha ao excluir o comprovante do Storage:', error);
                alert(`O lançamento foi excluído, mas o arquivo não pôde ser removido: ${error.message || 'erro desconhecido'}.`);
            }
        }
        renderWorkers();
        renderRentals();
        renderReports();
        renderFinancials();
    }
};

const renderWorkers = () => {
    const container = document.getElementById('workers-list');
    container.innerHTML = '';

    state.workers.forEach(w => {
        const totals = getWorkerTotals(w);
        const vales = state.vales.filter(v => v.workerId === w.id);
        const toPay = totals.due;

        const card = document.createElement('div');
        card.className = 'bg-white border rounded p-3 shadow-sm';
        card.innerHTML = `
            <div class="flex justify-between items-center mb-2">
                <h4 class="font-bold text-gray-800">${escapeHTML(w.name)}</h4>
                <div class="flex items-center space-x-2">
                    <span class="text-xs bg-orange-100 text-orange-800 px-2 py-1 rounded">Diária: ${formatMoney(Number(w.rate) || 0)}</span>
                    <button onclick="deleteWorker('${w.id}')" class="text-red-300 hover:text-red-500 text-xs">🗑️</button>
                </div>
            </div>
            
            <div class="bg-gray-50 p-2 rounded text-sm mb-2 space-y-1 border border-gray-100">
                <div class="flex justify-between text-gray-600">
                    <span>🗓️ Bruto (${totals.days} dias)</span>
                    <span class="font-medium">${formatMoney(totals.gross)}</span>
                </div>
                <div class="flex justify-between text-red-500">
                    <span>💸 Vales/Adiant.</span>
                    <span>- ${formatMoney(totals.advances)}</span>
                </div>
                <div class="flex justify-between text-blue-600">
                    <span>✅ Já pago</span>
                    <span>- ${formatMoney(totals.paid)}</span>
                </div>
                <div class="flex justify-between border-t border-gray-200 pt-1 mt-1">
                    <span class="font-bold text-gray-800">Líquido a Pagar</span>
                    <span class="font-bold ${toPay >= 0 ? 'text-green-700' : 'text-red-600'}">${formatMoney(toPay)}</span>
                </div>
            </div>

            <div class="flex space-x-2 mb-2">
                <button onclick="addWorkDay('${w.id}')" class="flex-grow bg-blue-600 text-white py-2 rounded text-xs font-bold hover:bg-blue-700 flex items-center justify-center">
                    + Dia Trab.
                </button>
                <button onclick="addVale('${w.id}')" class="flex-grow bg-red-100 text-red-600 border border-red-200 py-2 rounded text-xs font-bold hover:bg-red-200 flex items-center justify-center">
                    - Dar Vale
                </button>
                <button onclick="prepareWorkerPayment('${w.id}')" class="flex-grow bg-green-100 text-green-700 border border-green-200 py-2 rounded text-xs font-bold">
                    Pagar
                </button>
            </div>

            <details class="mt-1 border-t pt-1">
                <summary class="text-[10px] text-gray-400 cursor-pointer text-center">Ver dias e vales</summary>
                <div class="mt-2 text-xs grid grid-cols-2 gap-2">
                    <div>
                        <strong class="block text-gray-600 mb-1">Dias:</strong>
                        <ul class="text-gray-500 space-y-1">
                            ${state.workLogs.filter(l => l.workerId === w.id).map(l => `<li>• ${escapeHTML(formatDateForDisplay(l.workDate || l.date))}</li>`).join('') || '<li>Nenhum</li>'}
                        </ul>
                    </div>
                    <div>
                        <strong class="block text-red-500 mb-1">Vales:</strong>
                        <ul class="text-gray-500 space-y-1">
                            ${vales.map(v => `<li>• ${formatMoney(Number(v.value) || 0)} <span class="text-[9px] text-gray-400">(${escapeHTML(v.desc)})</span></li>`).join('') || '<li>Nenhum</li>'}
                        </ul>
                    </div>
                </div>
            </details>
        `;
        container.appendChild(card);
    });
    refreshPaymentEntities();
};

const refreshPaymentEntities = (preferredId = '') => {
    const type = document.getElementById('payment-entity-type').value;
    const select = document.getElementById('payment-entity');
    const records = type === 'worker'
        ? state.workers.map(worker => ({ id: worker.id, label: worker.name }))
        : type === 'rental' ? state.rentals.map(rental => ({
            id: rental.id,
            label: `${rental.equipment}${rental.returnedDate ? ' (devolvido)' : ''}`
        })) : state.purchases.map(purchase => ({
            id: purchase.id,
            label: `${purchase.item}${purchase.actualCost != null ? ` · pendente ${formatMoney(getPurchaseTotals(purchase).pending)}` : ' · registre o custo real'}`
        }));
    select.innerHTML = records.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.label)}</option>`).join('');
    if(preferredId && records.some(item => item.id === preferredId)) select.value = preferredId;
    updatePaymentAmountSuggestion();
};

const updatePaymentAmountSuggestion = () => {
    const type = document.getElementById('payment-entity-type').value;
    const id = document.getElementById('payment-entity').value;
    const amountInput = document.getElementById('linked-payment-amount');
    amountInput.removeAttribute('max');
    if(type !== 'worker') {
        if(type === 'purchase') {
            const purchase = state.purchases.find(item => item.id === id);
            if(purchase) {
                const pending = getPurchaseTotals(purchase).pending;
                amountInput.value = pending ? pending.toFixed(2) : '';
                if(pending) amountInput.max = pending.toFixed(2);
            } else amountInput.value = '';
            return;
        }
        amountInput.value = '';
        return;
    }
    const worker = state.workers.find(item => item.id === id);
    if(!worker) {
        amountInput.value = '';
        return;
    }
    const due = Math.max(0, getWorkerTotals(worker).due);
    amountInput.value = due ? due.toFixed(2) : '';
    amountInput.max = due.toFixed(2);
};

window.prepareWorkerPayment = (workerId) => {
    document.getElementById('payment-entity-type').value = 'worker';
    refreshPaymentEntities(workerId);
    document.getElementById('linked-payment-amount').focus();
    document.getElementById('form-linked-payment').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

document.getElementById('payment-entity-type').addEventListener('change', () => refreshPaymentEntities());
document.getElementById('payment-entity').addEventListener('change', updatePaymentAmountSuggestion);

const renderRentals = () => {
    const container = document.getElementById('rentals-list');
    const startInput = document.getElementById('rental-start');
    const dueInput = document.getElementById('rental-due');
    const paymentDateInput = document.getElementById('linked-payment-date');
    if(!startInput.value) startInput.value = getLocalDateISO();
    if(!dueInput.value) dueInput.value = getLocalDateISO(new Date(Date.now() + 86400000));
    if(!paymentDateInput.value) paymentDateInput.value = getLocalDateISO();
    container.innerHTML = '';
    if(state.rentals.length === 0) {
        container.innerHTML = '<p class="text-center text-xs text-gray-400">Nenhum equipamento alugado nesta obra.</p>';
        refreshPaymentEntities();
        return;
    }

    state.rentals.slice().sort((a, b) => b.startDate.localeCompare(a.startDate)).forEach((rental) => {
        const totals = getRentalTotals(rental);
        const overdue = !rental.returnedDate && rental.expectedReturnDate < getLocalDateISO();
        const card = document.createElement('article');
        card.className = 'rounded border bg-white p-3';
        const header = document.createElement('div');
        header.className = 'flex justify-between gap-2';
        const info = document.createElement('div');
        const title = document.createElement('h4');
        title.className = 'font-bold text-sm';
        title.textContent = rental.equipment;
        const supplier = document.createElement('p');
        supplier.className = 'text-[10px] text-gray-500';
        supplier.textContent = `${rental.supplier}${rental.contact ? ` · ${rental.contact}` : ''}`;
        info.append(title, supplier);
        const status = document.createElement('span');
        status.className = `h-fit rounded px-2 py-1 text-[10px] font-bold ${rental.returnedDate ? 'bg-gray-100 text-gray-600' : overdue ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`;
        status.textContent = rental.returnedDate ? `Devolvido ${formatDateForDisplay(rental.returnedDate)}` : overdue ? 'Devolução atrasada' : 'Em uso';
        header.append(info, status);
        const dates = document.createElement('p');
        dates.className = 'mt-2 text-[10px] text-gray-600';
        dates.textContent = `Retirada ${formatDateForDisplay(rental.startDate)} · Prevista ${formatDateForDisplay(rental.expectedReturnDate)}${rental.returnedDate ? ` · Real ${formatDateForDisplay(rental.returnedDate)}` : ''}`;
        const values = document.createElement('div');
        values.className = 'mt-2 grid grid-cols-2 gap-2 rounded bg-gray-50 p-2 text-xs';
        values.innerHTML = `<span>Diária: <strong>${formatMoney(Number(rental.dailyRate) || 0)}</strong></span><span>${totals.days} diária(s): <strong>${formatMoney(totals.accrued)}</strong></span><span>Caução: ${formatMoney(Number(rental.deposit) || 0)}</span><span>Pago: <strong>${formatMoney(totals.paid)}</strong></span>`;
        const actions = document.createElement('div');
        actions.className = 'mt-2 flex justify-end gap-3 text-xs';
        if(!rental.returnedDate) {
            const returnButton = document.createElement('button');
            returnButton.type = 'button';
            returnButton.className = 'text-amber-700 underline';
            returnButton.textContent = 'Registrar devolução';
            returnButton.addEventListener('click', () => { void returnRental(rental.id); });
            actions.appendChild(returnButton);
        }
        const payButton = document.createElement('button');
        payButton.type = 'button';
        payButton.className = 'text-green-700 underline';
        payButton.textContent = 'Registrar pagamento';
        payButton.addEventListener('click', () => prepareRentalPayment(rental.id));
        actions.appendChild(payButton);
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'text-red-500 underline';
        deleteButton.textContent = 'Excluir';
        deleteButton.addEventListener('click', () => { void deleteRental(rental.id); });
        actions.appendChild(deleteButton);
        card.append(header, dates, values, actions);
        container.appendChild(card);
    });
    refreshPaymentEntities();
};

const renderTasks = () => {
    const container = document.getElementById('tasks-list');
    const workerSelect = document.getElementById('task-worker');
    if(!container || !workerSelect) return;
    const selectedWorker = workerSelect.value;
    workerSelect.innerHTML = '<option value="">Não definido</option>' +
        state.workers.map(worker => `<option value="${escapeHTML(worker.id)}">${escapeHTML(worker.name)}</option>`).join('');
    if(state.workers.some(worker => worker.id === selectedWorker)) workerSelect.value = selectedWorker;
    const evidenceTask = document.getElementById('evidence-task');
    if(evidenceTask && !document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();

    container.replaceChildren();
    if(state.tasks.length === 0) {
        container.innerHTML = '<p class="text-center text-xs text-gray-400">Nenhuma etapa cadastrada nesta obra.</p>';
        return;
    }

    const statusLabels = { pending: 'Pendente', in_progress: 'Em andamento', completed: 'Concluída' };
    state.tasks.slice().sort((a, b) => (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31'))
        .forEach((task) => {
            const card = document.createElement('article');
            card.className = 'rounded border bg-white p-3';
            const header = document.createElement('div');
            header.className = 'flex items-start justify-between gap-2';
            const title = document.createElement('div');
            const heading = document.createElement('h4');
            heading.className = 'text-sm font-bold text-gray-800';
            heading.textContent = task.title;
            title.appendChild(heading);
            if(task.description) {
                const description = document.createElement('p');
                description.className = 'mt-1 whitespace-pre-wrap text-xs text-gray-500';
                description.textContent = task.description;
                title.appendChild(description);
            }
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'text-xs text-red-500 underline';
            remove.textContent = 'Excluir';
            remove.addEventListener('click', () => { void deleteTask(task.id); });
            header.append(title, remove);
            const assignedWorker = state.workers.find(worker => worker.id === task.workerId);
            const meta = document.createElement('p');
            meta.className = 'mt-2 text-[10px] text-gray-500';
            meta.textContent = `${task.dueDate ? `Prazo: ${formatDateForDisplay(task.dueDate)}` : 'Sem prazo'}${assignedWorker ? ` · ${assignedWorker.name}` : ''}`;
            const status = document.createElement('select');
            status.className = 'mt-2 w-full rounded border p-2 text-xs';
            status.innerHTML = Object.entries(statusLabels).map(([value, label]) =>
                `<option value="${value}">${label}</option>`
            ).join('');
            status.value = statusLabels[task.status] ? task.status : 'pending';
            status.addEventListener('change', () => {
                task.status = status.value;
                task.completedAt = task.status === 'completed' ? getLocalDateISO() : '';
                saveData();
                renderTasks();
            });
            card.append(header, meta, status);
            container.appendChild(card);
        });
};

window.deleteTask = (taskId) => {
    const task = state.tasks.find(item => item.id === taskId);
    if(!task || !confirm(`Excluir a etapa "${task.title}"? As evidências permanecerão no diário.`)) return;
    state.tasks = state.tasks.filter(item => item.id !== taskId);
    state.evidence = state.evidence.map(item => item.taskId === taskId ? { ...item, taskId: '' } : item);
    saveData();
    renderTasks();
    if(!document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();
};

document.getElementById('form-add-task').addEventListener('submit', (event) => {
    event.preventDefault();
    const title = document.getElementById('task-title').value.trim();
    const description = document.getElementById('task-description').value.trim();
    const dueDate = document.getElementById('task-due-date').value;
    if(!title || (dueDate && !isValidDateISO(dueDate))) return alert('Informe uma etapa e um prazo válido.');
    state.tasks.push({
        id: getID(),
        title,
        description,
        dueDate,
        workerId: document.getElementById('task-worker').value,
        status: 'pending',
        completedAt: ''
    });
    saveData();
    event.target.reset();
    renderTasks();
    renderDashboard();
});

const renderPurchases = () => {
    const container = document.getElementById('purchases-list');
    if(!container) return;
    container.replaceChildren();
    if(state.purchases.length === 0) {
        container.innerHTML = '<p class="text-center text-xs text-gray-400">Nenhuma compra planejada nesta obra.</p>';
        refreshPaymentEntities();
        return;
    }

    const statusLabels = { planned: 'Planejada', purchased: 'Comprada', received: 'Recebida' };
    state.purchases.slice().sort((a, b) => (a.neededBy || '9999-12-31').localeCompare(b.neededBy || '9999-12-31'))
        .forEach((purchase) => {
            const totals = getPurchaseTotals(purchase);
            const card = document.createElement('article');
            card.className = 'rounded border bg-white p-3';
            const header = document.createElement('div');
            header.className = 'flex items-start justify-between gap-2';
            const info = document.createElement('div');
            const title = document.createElement('h4');
            title.className = 'text-sm font-bold';
            title.textContent = purchase.item;
            const details = document.createElement('p');
            details.className = 'text-[10px] text-gray-500';
            details.textContent = `${purchase.quantity} ${purchase.unit}${purchase.supplier ? ` · ${purchase.supplier}` : ''}`;
            info.append(title, details);
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'text-xs text-red-500 underline';
            remove.textContent = 'Excluir';
            remove.addEventListener('click', () => { void deletePurchase(purchase.id); });
            header.append(info, remove);
            const meta = document.createElement('p');
            meta.className = 'mt-2 text-[10px] text-gray-500';
            meta.textContent = `${purchase.neededBy ? `Necessária até ${formatDateForDisplay(purchase.neededBy)}` : 'Sem data necessária'} · ${statusLabels[purchase.status] || 'Planejada'}`;
            const values = document.createElement('div');
            values.className = 'mt-2 grid grid-cols-2 gap-2 rounded bg-gray-50 p-2 text-xs';
            values.innerHTML = `<span>Previsto: <strong>${formatMoney(totals.estimated)}</strong></span><span>Real: <strong>${formatMoney(totals.actual)}</strong></span><span>Pago: ${formatMoney(totals.paid)}</span><span>Pendente: <strong>${formatMoney(totals.pending)}</strong></span>`;
            const actions = document.createElement('div');
            actions.className = 'mt-2 flex justify-end gap-3 text-xs';
            if(purchase.status === 'planned') {
                const bought = document.createElement('button');
                bought.type = 'button';
                bought.className = 'text-lime-800 underline';
                bought.textContent = 'Registrar compra';
                bought.addEventListener('click', () => markPurchasePurchased(purchase.id));
                actions.appendChild(bought);
            }
            if(purchase.status !== 'received') {
                const received = document.createElement('button');
                received.type = 'button';
                received.className = 'text-cyan-800 underline';
                received.textContent = 'Marcar recebida';
                received.addEventListener('click', () => markPurchaseReceived(purchase.id));
                actions.appendChild(received);
            }
            const pay = document.createElement('button');
            pay.type = 'button';
            pay.className = 'text-green-700 underline';
            pay.textContent = 'Registrar pagamento';
            pay.disabled = totals.pending <= 0;
            pay.addEventListener('click', () => preparePurchasePayment(purchase.id));
            actions.appendChild(pay);
            card.append(header, meta, values, actions);
            container.appendChild(card);
        });
    refreshPaymentEntities();
};

const markPurchasePurchased = (purchaseId) => {
    const purchase = state.purchases.find(item => item.id === purchaseId);
    if(!purchase) return false;
    const suggested = Number(purchase.estimatedCost) || 0;
    const actualText = prompt('Qual foi o custo real da compra? (R$)', suggested.toFixed(2).replace('.', ','));
    if(actualText === null) return false;
    const enteredAmount = actualText.trim();
    const normalizedAmount = enteredAmount.includes(',')
        ? enteredAmount.replace(/\./g, '').replace(',', '.')
        : enteredAmount;
    const actualCost = Number(normalizedAmount);
    if(!enteredAmount || !Number.isFinite(actualCost) || actualCost < 0) {
        alert('Informe um custo real válido, igual ou maior que zero.');
        return false;
    }
    purchase.actualCost = actualCost;
    purchase.status = 'purchased';
    purchase.purchasedAt = getLocalDateISO();
    saveData();
    renderPurchases();
    renderReports();
    return true;
};

const markPurchaseReceived = (purchaseId) => {
    const purchase = state.purchases.find(item => item.id === purchaseId);
    if(!purchase) return;
    if(purchase.actualCost == null && !markPurchasePurchased(purchaseId)) return;
    purchase.status = 'received';
    purchase.receivedAt = getLocalDateISO();
    saveData();
    renderPurchases();
    renderReports();
};

const deletePurchase = async (purchaseId) => {
    const purchase = state.purchases.find(item => item.id === purchaseId);
    if(!purchase || !confirm(`Excluir a compra "${purchase.item}"? Pagamentos já lançados continuarão no fluxo de caixa.`)) return;
    state.financials = state.financials.map(item => item.purchaseId === purchaseId
        ? { ...item, purchaseId: undefined }
        : item);
    state.purchases = state.purchases.filter(item => item.id !== purchaseId);
    saveData();
    renderFinancials();
    renderPurchases();
    renderReports();
};

window.preparePurchasePayment = (purchaseId) => {
    document.getElementById('payment-entity-type').value = 'purchase';
    refreshPaymentEntities(purchaseId);
    document.getElementById('linked-payment-amount').focus();
    document.getElementById('form-linked-payment').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

document.getElementById('form-add-purchase').addEventListener('submit', (event) => {
    event.preventDefault();
    const item = document.getElementById('purchase-item').value.trim();
    const quantity = Number(document.getElementById('purchase-quantity').value);
    const unit = document.getElementById('purchase-unit').value.trim();
    const neededBy = document.getElementById('purchase-needed-by').value;
    const estimatedCost = Number(document.getElementById('purchase-estimate').value);
    if(!item || !unit || !Number.isFinite(quantity) || quantity <= 0
        || !Number.isFinite(estimatedCost) || estimatedCost < 0
        || (neededBy && !isValidDateISO(neededBy))) {
        return alert('Confira material, quantidade, unidade, data e custo previsto.');
    }
    state.purchases.push({
        id: getID(),
        item,
        quantity,
        unit,
        supplier: document.getElementById('purchase-supplier').value.trim(),
        neededBy,
        estimatedCost,
        actualCost: null,
        status: 'planned'
    });
    saveData();
    event.target.reset();
    document.getElementById('purchase-estimate').value = '0';
    renderPurchases();
    renderDashboard();
});

window.prepareRentalPayment = (rentalId) => {
    document.getElementById('payment-entity-type').value = 'rental';
    refreshPaymentEntities(rentalId);
    document.getElementById('linked-payment-amount').value = '';
    document.getElementById('linked-payment-amount').focus();
    document.getElementById('form-linked-payment').scrollIntoView({ behavior: 'smooth', block: 'center' });
};

window.returnRental = async (rentalId) => {
    const rental = state.rentals.find(item => item.id === rentalId);
    if(!rental || rental.returnedDate) return;
    const returnDate = prompt('Data da devolução (AAAA-MM-DD):', getLocalDateISO());
    if(!returnDate) return;
    if(!isValidDateISO(returnDate) || returnDate < rental.startDate) {
        return alert('Informe uma data válida igual ou posterior à retirada.');
    }
    rental.returnedDate = returnDate;
    saveData();
    renderRentals();
    renderReports();
};

window.deleteRental = async (rentalId) => {
    const rental = state.rentals.find(item => item.id === rentalId);
    if(!rental || !confirm('Excluir esta locação? Os pagamentos já lançados continuarão no fluxo de caixa.')) return;
    state.financials = state.financials.map(item => item.rentalId === rentalId
        ? { ...item, rentalId: undefined }
        : item);
    state.rentals = state.rentals.filter(item => item.id !== rentalId);
    saveData();
    renderFinancials();
    renderRentals();
    renderReports();
};

document.getElementById('form-add-rental').addEventListener('submit', (event) => {
    event.preventDefault();
    const equipment = document.getElementById('rental-equipment').value.trim();
    const supplier = document.getElementById('rental-supplier').value.trim();
    const contact = document.getElementById('rental-contact').value.trim();
    const startDate = document.getElementById('rental-start').value;
    const expectedReturnDate = document.getElementById('rental-due').value;
    const dailyRate = Number(document.getElementById('rental-rate').value);
    const deposit = Number(document.getElementById('rental-deposit').value) || 0;
    if(!equipment || !supplier || !isValidDateISO(startDate) || !isValidDateISO(expectedReturnDate)
        || expectedReturnDate < startDate || !Number.isFinite(dailyRate) || dailyRate <= 0
        || !Number.isFinite(deposit) || deposit < 0) {
        return alert('Confira equipamento, fornecedor, datas, diária e caução.');
    }
    state.rentals.push({
        id: getID(),
        equipment,
        supplier,
        contact,
        startDate,
        expectedReturnDate,
        dailyRate,
        deposit,
        returnedDate: ''
    });
    saveData();
    event.target.reset();
    document.getElementById('rental-start').value = getLocalDateISO();
    document.getElementById('rental-due').value = getLocalDateISO(new Date(Date.now() + 86400000));
    renderRentals();
    renderReports();
});

document.getElementById('form-linked-payment').addEventListener('submit', async (event) => {
    event.preventDefault();
    const type = document.getElementById('payment-entity-type').value;
    const entityId = document.getElementById('payment-entity').value;
    const amount = Number(document.getElementById('linked-payment-amount').value);
    const date = document.getElementById('linked-payment-date').value;
    const paymentMethod = document.getElementById('linked-payment-method').value;
    const file = document.getElementById('linked-payment-file').files[0];
    const button = document.getElementById('btn-linked-payment');
    let uploadedPath = '';
    let transactionId = '';
    let transaction;

    try {
        if(!Number.isFinite(amount) || amount <= 0 || !isValidDateISO(date)) throw new Error('Informe um valor e uma data válidos.');
        let desc;
        if(type === 'worker') {
            const worker = state.workers.find(item => item.id === entityId);
            if(!worker) throw new Error('Selecione um funcionário válido.');
            const balance = getWorkerTotals(worker).due;
            if(balance <= 0 || amount > balance + 0.00001) {
                throw new Error(`O pagamento não pode ultrapassar o saldo devido de ${formatMoney(Math.max(0, balance))}.`);
            }
            desc = `Pagamento funcionário - ${worker.name}`;
        } else if(type === 'rental') {
            const rental = state.rentals.find(item => item.id === entityId);
            if(!rental) throw new Error('Selecione uma locação válida.');
            desc = `Pagamento locação - ${rental.equipment}`;
        } else if(type === 'purchase') {
            const purchase = state.purchases.find(item => item.id === entityId);
            if(!purchase || Number(purchase.actualCost) <= 0) throw new Error('Registre a compra e o custo real antes de pagar.');
            const balance = getPurchaseTotals(purchase).pending;
            if(balance <= 0 || amount > balance + 0.00001) {
                throw new Error(`O pagamento não pode ultrapassar o saldo pendente de ${formatMoney(balance)}.`);
            }
            desc = `Pagamento material - ${purchase.item}`;
        } else {
            throw new Error('Selecione funcionário, locação ou compra.');
        }

        if(file && (!supabaseClient || !currentUser)) throw new Error('Entre na conta Supabase para armazenar o comprovante.');
        button.disabled = true;
        transactionId = getID();
        if(file) {
            const mimeType = getReceiptMimeType(file);
            const extension = mimeType === 'application/pdf'
                ? 'pdf'
                : mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
            uploadedPath = `${currentUser.id}/${getActiveWork().id}/${transactionId}/comprovante.${extension}`;
            const { error } = await supabaseClient.storage.from(PAYMENT_BUCKET)
                .upload(uploadedPath, file, { contentType: mimeType, upsert: false });
            if(error) throw error;
        }

        transaction = {
            id: transactionId,
            type: 'out',
            desc,
            val: amount,
            date,
            timestamp: new Date(`${date}T12:00:00`).toISOString(),
            category: type === 'worker' ? 'pagamento-funcionario' : type === 'rental' ? 'locacao' : 'material',
            paymentMethod,
            ...(type === 'worker' ? { workerId: entityId }
                : type === 'rental' ? { rentalId: entityId }
                    : { purchaseId: entityId }),
            ...(uploadedPath ? { proofPath: uploadedPath } : {})
        };
        state.financials.unshift(transaction);
        if(supabaseClient && currentUser) await saveDataAndWait();
        else saveData();
        event.target.reset();
        document.getElementById('linked-payment-date').value = getLocalDateISO();
        renderFinancials();
        renderWorkers();
        renderRentals();
        renderPurchases();
        renderReports();
        alert('Pagamento registrado no fluxo de caixa.');
    } catch(error) {
        if(transactionId && transaction) state.financials = state.financials.filter(item => item.id !== transactionId);
        if(transactionId && transaction) persistLocalData();
        if(uploadedPath) {
            try {
                const { error: cleanupError } = await supabaseClient.storage.from(PAYMENT_BUCKET).remove([uploadedPath]);
                if(cleanupError) throw cleanupError;
            } catch(cleanupError) {
                console.error('Não foi possível remover um comprovante não salvo:', cleanupError);
            }
        }
        console.error('Falha ao registrar pagamento:', error);
        alert(`Não foi possível registrar o pagamento: ${error.message || 'erro desconhecido'}.`);
    } finally {
        button.disabled = false;
    }
});

document.getElementById('form-add-worker').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('worker-name').value.trim();
    const rate = parseFloat(document.getElementById('worker-rate').value);

    if(!name || !Number.isFinite(rate) || rate <= 0) {
        return alert('Informe um nome e valor de diária válido maior que zero.');
    }

    state.workers.push({ id: getID(), name, rate });
    saveData();
    renderWorkers();
    renderReports();
    renderDashboard();
    if(!document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();
    e.target.reset();
});

window.addWorkDay = (workerId) => {
    const today = getLocalDateISO();
    if(confirm(`Confirmar dia de trabalho para hoje (${formatDateForDisplay(today)})?`)) {
        state.workLogs.push({ id: getID(), workerId, workDate: today, date: today });
        saveData();
        renderWorkers();
        renderReports();
    }
};

window.addVale = (workerId) => {
    const valStr = prompt('Qual o valor do Vale? (R$)');
    if(!valStr) return;
    
    const val = parseFloat(valStr.replace(',', '.'));
    if(isNaN(val) || val <= 0) return alert('Valor inválido!');
    
    const desc = prompt('Descrição (opcional, ex: Almoço):') || 'Adiantamento';
    
    state.vales.push({
        id: getID(),
        workerId,
        value: val,
        desc,
        date: getLocalDateISO()
    });
    saveData();
    renderWorkers();
    renderReports();
};

window.deleteWorker = (id) => {
    if(confirm('Remover este funcionário? Dias e vales serão apagados; registros visuais e despesas já pagas serão mantidos sem vínculo.')) {
        state.workers = state.workers.filter(w => w.id !== id);
        state.workLogs = state.workLogs.filter(l => l.workerId !== id);
        state.vales = state.vales.filter(v => v.workerId !== id);
        state.financials = state.financials.map(item => item.workerId === id
            ? { ...item, workerId: undefined }
            : item);
        state.evidence = state.evidence.map(item => item.workerId === id
            ? { ...item, workerId: undefined }
            : item);
        state.tasks = state.tasks.map(item => item.workerId === id
            ? { ...item, workerId: '' }
            : item);
        saveData();
        renderWorkers();
        renderTasks();
        renderFinancials();
        renderReports();
        if(!document.getElementById('view-evolucao').classList.contains('hidden')) renderEvidence();
    }
};

renderAppData();
document.getElementById('client-name').addEventListener('input', persistCurrentBudgetDraft);
document.getElementById('client-project').addEventListener('input', persistCurrentBudgetDraft);

initializeAuthentication();
