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
        set vales(value) { activeWork().vales = value; }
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

    if(tabName === 'historico') renderSavedBudgets();
    if(tabName === 'gestao') { renderFinancials(); renderWorkers(); }
};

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
    queueCloudSave();
};

const saveDataAndWait = async () => {
    persistLocalData();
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
            .from('payment-proofs')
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
        currentUser = null;
        loadingUserId = null;
        clearTimeout(cloudSaveTimer);
        app.classList.add('hidden');
        gate.classList.remove('hidden');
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
        setSyncStatus(savedData ? 'Sincronizado' : 'Salvando seus dados na nuvem...');
        if(!savedData) queueCloudSave();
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
        setSyncStatus('Modo local — configure o Supabase para ativar login e sincronização.');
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
        if(f.type === 'in') totalIn += f.val;
        else totalOut += f.val;

        const transactionDate = f.timestamp
            ? new Date(f.timestamp).toLocaleString('pt-BR')
            : f.date;
        const parties = [
            f.transferredFrom ? `De: ${escapeHTML(f.transferredFrom)}` : '',
            f.transferredTo ? `Para: ${escapeHTML(f.transferredTo)}` : ''
        ].filter(Boolean).join(' · ');
        const li = document.createElement('li');
        li.className = 'py-2 flex justify-between items-center gap-2';
        li.innerHTML = `
            <div class="flex items-center">
                <span class="mr-2 text-base">${f.type === 'in' ? '🟢' : '🔴'}</span>
                <div>
                    <span class="block font-medium text-gray-700">${escapeHTML(f.desc)}</span>
                    <span class="block text-[10px] text-gray-400">${escapeHTML(transactionDate)}</span>
                    ${parties ? `<span class="block text-[10px] text-gray-500">${parties}</span>` : ''}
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
            .from('payment-proofs')
            .upload(uploadedPath, file, { contentType: mimeType, upsert: false });
        if(uploadError) throw uploadError;

        state.financials.unshift({
            id: transactionId,
            type,
            desc: description,
            val: value,
            date: timestamp.toLocaleDateString('pt-BR'),
            timestamp: timestamp.toISOString(),
            transferredFrom: document.getElementById('proof-from').value.trim(),
            transferredTo: document.getElementById('proof-to').value.trim(),
            proofPath: uploadedPath
        });
        await saveDataAndWait();

        renderFinancials();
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
                const { error: cleanupError } = await supabaseClient.storage.from('payment-proofs').remove([uploadedPath]);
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
            .from('payment-proofs')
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

    if(!desc || (type !== 'in' && type !== 'out') || !Number.isFinite(val) || val <= 0) {
        return alert('Informe tipo, descrição e valor válido maior que zero.');
    }
    
    state.financials.unshift({
        id: getID(),
        type, desc, val,
        date: new Date().toLocaleDateString('pt-BR')
    });
    saveData();
    renderFinancials();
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
        renderFinancials();
    }
};

const renderWorkers = () => {
    const container = document.getElementById('workers-list');
    container.innerHTML = '';

    state.workers.forEach(w => {
        const days = state.workLogs.filter(l => l.workerId === w.id).length;
        const totalDue = days * w.rate;
        const vales = state.vales.filter(v => v.workerId === w.id);
        const totalVales = vales.reduce((acc, v) => acc + v.value, 0);
        const toPay = totalDue - totalVales;

        const card = document.createElement('div');
        card.className = 'bg-white border rounded p-3 shadow-sm';
        card.innerHTML = `
            <div class="flex justify-between items-center mb-2">
                <h4 class="font-bold text-gray-800">${w.name}</h4>
                <div class="flex items-center space-x-2">
                    <span class="text-xs bg-orange-100 text-orange-800 px-2 py-1 rounded">Diária: ${formatMoney(w.rate)}</span>
                    <button onclick="deleteWorker('${w.id}')" class="text-red-300 hover:text-red-500 text-xs">🗑️</button>
                </div>
            </div>
            
            <div class="bg-gray-50 p-2 rounded text-sm mb-2 space-y-1 border border-gray-100">
                <div class="flex justify-between text-gray-600">
                    <span>🗓️ Bruto (${days} dias)</span>
                    <span class="font-medium">${formatMoney(totalDue)}</span>
                </div>
                <div class="flex justify-between text-red-500">
                    <span>💸 Vales/Adiant.</span>
                    <span>- ${formatMoney(totalVales)}</span>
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
            </div>

            <details class="mt-1 border-t pt-1">
                <summary class="text-[10px] text-gray-400 cursor-pointer text-center">Ver dias e vales</summary>
                <div class="mt-2 text-xs grid grid-cols-2 gap-2">
                    <div>
                        <strong class="block text-gray-600 mb-1">Dias:</strong>
                        <ul class="text-gray-500 space-y-1">
                            ${state.workLogs.filter(l => l.workerId === w.id).map(l => `<li>• ${l.date}</li>`).join('') || '<li>Nenhum</li>'}
                        </ul>
                    </div>
                    <div>
                        <strong class="block text-red-500 mb-1">Vales:</strong>
                        <ul class="text-gray-500 space-y-1">
                            ${vales.map(v => `<li>• ${formatMoney(v.value)} <span class="text-[9px] text-gray-400">(${v.desc})</span></li>`).join('') || '<li>Nenhum</li>'}
                        </ul>
                    </div>
                </div>
            </details>
        `;
        container.appendChild(card);
    });
};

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
    e.target.reset();
});

window.addWorkDay = (workerId) => {
    const today = new Date().toLocaleDateString('pt-BR');
    if(confirm(`Confirmar dia de trabalho para hoje (${today})?`)) {
        state.workLogs.push({ id: getID(), workerId, date: today });
        saveData();
        renderWorkers();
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
        date: new Date().toLocaleDateString('pt-BR')
    });
    saveData();
    renderWorkers();
};

window.deleteWorker = (id) => {
    if(confirm('Remover este trabalhador e TODO o histórico (dias e vales)?')) {
        state.workers = state.workers.filter(w => w.id !== id);
        state.workLogs = state.workLogs.filter(l => l.workerId !== id);
        state.vales = state.vales.filter(v => v.workerId !== id);
        saveData();
        renderWorkers();
    }
};

renderAppData();
document.getElementById('client-name').addEventListener('input', persistCurrentBudgetDraft);
document.getElementById('client-project').addEventListener('input', persistCurrentBudgetDraft);

initializeAuthentication();
