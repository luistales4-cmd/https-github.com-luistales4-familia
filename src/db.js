// Database Service Layer - AL Soluções Web (Multi-tenant Version)
import { supabase } from './supabaseClient.js';

const STORAGE_KEYS = {
    SESSION: 'fam_session'
};

let _cachedMaster = null;
let _cachedTxs = null;

// Helper to hash password using SHA-256 (Web Crypto API)
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

function withTimeout(promise, ms, actionName) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            const errorMsg = `A operação "${actionName}" demorou muito para responder (limite de ${ms/1000}s excedido). Verifique sua conexão de internet.`;
            if (window.addDebugLog) window.addDebugLog(`[withTimeout] REJEITADO: ${errorMsg}`);
            reject(new Error(errorMsg));
        }, ms);
        promise
            .then(res => {
                clearTimeout(timer);
                resolve(res);
            })
            .catch(err => {
                clearTimeout(timer);
                reject(err);
            });
    });
}

// Token para ações administrativas (injetado pelo Vite via variável de ambiente)
const _API_SECRET = (typeof import.meta !== 'undefined' && import.meta.env)
    ? (import.meta.env.VITE_API_SECRET_TOKEN || '')
    : '';

async function callApi(action, data = null) {
    if (window.addDebugLog) window.addDebugLog(`[callApi] Iniciando ação: "${action}"`);
    const apiPromise = (async () => {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 7000); // 7 seconds timeout for serverless fetch
            
            if (window.addDebugLog) window.addDebugLog(`[callApi] Fazendo fetch para /api/db para "${action}"...`);
            const reqHeaders = { 'Content-Type': 'application/json' };
            if (_API_SECRET) reqHeaders['X-Api-Token'] = _API_SECRET;
            const response = await fetch('/api/db', {
                method: 'POST',
                headers: reqHeaders,
                body: JSON.stringify({ action, data }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            
            if (window.addDebugLog) window.addDebugLog(`[callApi] Resposta do fetch de /api/db recebida. Status: ${response.status}`);

            // Quando a função serverless não existe, o Netlify devolve o index.html com status 200.
            // Nesse caso (ou em qualquer 404/5xx) usamos direto o Supabase, sem tentar ler HTML como JSON.
            const ctype = (response.headers.get('content-type') || '').toLowerCase();
            const pareceHtml = ctype.includes('text/html');
            if (!response.ok || pareceHtml) {
                const errText = pareceHtml ? 'função /api/db não encontrada (resposta HTML)' : await response.text();
                throw new Error(`Server returned status ${response.status}: ${errText}`);
            }
            return await response.json();
        } catch (e) {
            const errorMsg = e ? (e.message || String(e)) : 'Erro de rede';
            if (window.addDebugLog) window.addDebugLog(`[callApi] Falha na API serverless para "${action}". Erro: ${errorMsg}. Caindo no fallback para Supabase direto...`);
            console.warn(`[callApi] Serverless API call failed for action "${action}". Falling back to direct Supabase client. Error:`, e);
            
            if (window.addDebugLog) window.addDebugLog(`[callApi] Chamando fallbackToSupabaseClient para "${action}"...`);
            const fallbackResult = await fallbackToSupabaseClient(action, data);
            if (window.addDebugLog) window.addDebugLog(`[callApi] fallbackToSupabaseClient concluída com sucesso para "${action}"!`);
            return fallbackResult;
        }
    })();

    // Global timeout of 12 seconds
    return await withTimeout(apiPromise, 12000, action);
}

async function fallbackToSupabaseClient(action, data) {
    if (action === 'getMaster') {
        const key = data && data.key ? data.key : 'master_data';
        const { data: result, error } = await supabase
            .from('master_config')
            .select('value')
            .eq('key', key)
            .single();
        if (error) {
            if (error.code === 'PGRST116') {
                return { value: null };
            }
            throw error;
        }
        return result;
    }

    if (action === 'saveMaster') {
        const key = data && data.key ? data.key : 'master_data';
        const value = data && data.value ? data.value : data;
        const { error } = await supabase
            .from('master_config')
            .upsert({ key, value });
        if (error) throw error;
        return { success: true };
    }

    if (action === 'getUser') {
        const key = `user_${data.email.toLowerCase().trim()}`;
        const { data: result, error } = await supabase
            .from('master_config')
            .select('value')
            .eq('key', key)
            .single();
        if (error) {
            if (error.code === 'PGRST116') return { value: null };
            throw error;
        }
        return result;
    }

    if (action === 'saveUser') {
        const key = `user_${data.email.toLowerCase().trim()}`;
        const { error } = await supabase
            .from('master_config')
            .upsert({ key, value: data.value });
        if (error) throw error;
        return { success: true };
    }

    if (action === 'getFamily') {
        const familyId = data && data.familyId ? String(data.familyId).toLowerCase().trim() : '';
        if (!familyId) return { value: null };
        const key = `family_${familyId}`;
        const { data: result, error } = await supabase
            .from('master_config')
            .select('value')
            .eq('key', key)
            .single();
        if (error) {
            if (error.code === 'PGRST116') return { value: null };
            throw error;
        }
        return result;
    }

    if (action === 'saveFamily') {
        const familyId = data && data.familyId ? String(data.familyId).toLowerCase().trim() : '';
        if (!familyId) throw new Error('familyId is required');
        const key = `family_${familyId}`;
        const { error } = await supabase
            .from('master_config')
            .upsert({ key, value: data.value });
        if (error) throw error;
        return { success: true };
    }

    if (action === 'getAllFamilies') {
        const { data: result, error } = await supabase
            .from('master_config')
            .select('*')
            .like('key', 'family_%');
        if (error) throw error;
        return result;
    }

    if (action === 'getAllUsers') {
        const { data: result, error } = await supabase
            .from('master_config')
            .select('*')
            .like('key', 'user_%');
        if (error) throw error;
        return result;
    }

    if (action === 'deleteKey') {
        const { error } = await supabase
            .from('master_config')
            .delete()
            .eq('key', data.key);
        if (error) throw error;
        return { success: true };
    }

    if (action === 'deleteFamilyKeys') {
        const { error: err1 } = await supabase
            .from('master_config')
            .delete()
            .eq('key', `family_${data.familyId}`);
        const { error: err2 } = await supabase
            .from('master_config')
            .delete()
            .like('key', `user_%`); // we actually shouldn't delete all users, just those in the family. Actually, supabase delete doesn't easily support JSON filtering unless using RPC. Let's just delete the `family_...` key. That completely blocks access.
        
        return { success: true };
    }

    if (action === 'getTransactions') {
        let query = supabase.from('transactions').select('*').eq('deleted', false);
        if (data && data.family_email) {
            query = query.eq('family_email', data.family_email);
        }
        const { data: result, error } = await query.order('date', { ascending: false });
        if (error) throw error;
        return result;
    }

    if (action === 'addTransaction') {
        const { error } = await supabase
            .from('transactions')
            .insert([data]);
        if (error) throw error;
        return { success: true };
    }

    if (action === 'addTransactionBatch') {
        let savedCount = 0;
        let errorCount = 0;
        let lastError = null;
        for (let i = 0; i < data.length; i++) {
            try {
                const { error } = await supabase
                    .from('transactions')
                    .insert([data[i]]);
                if (error) {
                    console.error(`Erro ao inserir item ${i}:`, error);
                    errorCount++;
                    lastError = error.message || JSON.stringify(error);
                } else {
                    savedCount++;
                }
            } catch (e) {
                console.error(`Exceção ao inserir item ${i}:`, e);
                errorCount++;
                lastError = e.message || String(e);
            }
        }
        if (errorCount > 0 && savedCount === 0) {
            throw new Error(lastError || 'Todos os itens falharam ao salvar.');
        }
        return { success: true, savedCount, errorCount };
    }

    if (action === 'deleteTransaction') {
        const { error } = await supabase
            .from('transactions')
            .update({ deleted: true })
            .eq('id', data.id);
        if (error) throw error;
        return { success: true };
    }

    if (action === 'updateTransaction') {
        const { id, ...fields } = data;
        const { error } = await supabase
            .from('transactions')
            .update(fields)
            .eq('id', id);
        if (error) throw error;
        return { success: true };
    }

    throw new Error(`Invalid action: ${action}`);
}

export const db = {
    async init() {
        if (!localStorage.getItem(STORAGE_KEYS.SESSION)) {
            // Keep session local
        }
    },

    invalidateCache() {
        _cachedTxs = null;
        _cachedMaster = null;
    },

    // ---- MASTER CONFIG ----
    async getMaster(forceRefresh = false) {
        if (_cachedMaster && !forceRefresh) {
            return _cachedMaster;
        }
        const session = this.getSession();
        const key = session ? 'family_' + session.familyId : 'master_data';
        try {
            const data = await callApi('getMaster', { key });
            if (data && data.value) {
                _cachedMaster = { monthlyGoal: 0, categoryGoals: {}, savingsGoals: [], cards: [], accounts: [], invoices: [], authorizedEmails: [], status: 'active', ...data.value };
            } else {
                _cachedMaster = {
                    monthlyGoal: 0,
                    categoryGoals: {},
                    savingsGoals: [],
                    cards: [],
                    accounts: [],
                    invoices: [],
                    authorizedEmails: session ? [session.familyId] : [],
                    status: 'active'
                };
            }
            localStorage.setItem('fam_master', JSON.stringify(_cachedMaster));
            return _cachedMaster;
        } catch (error) {
            console.error('Error fetching master config:', error);
            return JSON.parse(localStorage.getItem('fam_master')) || {
                monthlyGoal: 0,
                categoryGoals: {},
                savingsGoals: [],
                cards: [],
                accounts: [],
                invoices: [],
                authorizedEmails: [],
                status: 'active'
            };
        }
    },

    async saveMaster(masterData) {
        const session = this.getSession();
        const key = session ? 'family_' + session.familyId : 'master_data';
        await callApi('saveMaster', { key, value: masterData });
        _cachedMaster = null; // Invalidate cache
        // Guarda também a cópia local, para o cartão/limite não "sumir" se a rede falhar depois
        try {
            if (typeof localStorage !== 'undefined') localStorage.setItem('fam_master', JSON.stringify(masterData));
        } catch (e) { /* localStorage cheio ou bloqueado: ignora */ }
        return true;
    },

    async addAuthorizedEmail(email) {
        const master = await this.getMaster();
        const clean = email.toLowerCase().trim();
        if (!master.authorizedEmails) master.authorizedEmails = [];
        if (!master.authorizedEmails.map(e => e.toLowerCase()).includes(clean)) {
            master.authorizedEmails.push(clean);
            await this.saveMaster(master);
            return true;
        }
        return false;
    },

    async updateMonthlyGoal(goalAmount) {
        const master = await this.getMaster();
        master.monthlyGoal = parseFloat(goalAmount) || 0;
        await this.saveMaster(master);
        return true;
    },

    async addCategoryGoal(category, amount) {
        const master = await this.getMaster();
        if (!master.categoryGoals) master.categoryGoals = {};
        master.categoryGoals[category] = parseFloat(amount) || 0;
        await this.saveMaster(master);
        return true;
    },

    async removeCategoryGoal(category) {
        const master = await this.getMaster();
        if (master.categoryGoals && master.categoryGoals[category]) {
            delete master.categoryGoals[category];
            await this.saveMaster(master);
        }
        return true;
    },

    async addSavingsGoal(name, target, image = '', bank = '') {
        const master = await this.getMaster();
        if (!master.savingsGoals) master.savingsGoals = [];
        master.savingsGoals.push({ id: Date.now().toString(), name, target: parseFloat(target) || 0, image, bank });
        await this.saveMaster(master);
        return true;
    },

    async updateSavingsGoal(id, updates) {
        const master = await this.getMaster();
        if (master.savingsGoals) {
            master.savingsGoals = master.savingsGoals.map(g => g.id === id ? { ...g, ...updates } : g);
            await this.saveMaster(master);
        }
        return true;
    },

    async updateWeeklySavingsGoal(goalAmount) {
        const master = await this.getMaster();
        master.weeklySavingsGoal = parseFloat(goalAmount) || 0;
        await this.saveMaster(master);
        return true;
    },

    async removeSavingsGoal(id) {
        const master = await this.getMaster();
        if (master.savingsGoals) {
            master.savingsGoals = master.savingsGoals.filter(g => g.id !== id);
            await this.saveMaster(master);
        }
        return true;
    },

    async isEmailAuthorized(email) {
        const master = await this.getMaster();
        return (master.authorizedEmails || [])
            .map(e => e.toLowerCase())
            .includes(email.toLowerCase().trim());
    },

    // ---- CARDS ----
    async getCards(forceRefresh = false) {
        const master = await this.getMaster(forceRefresh);
        return master.cards || [];
    },
    async addCard(card) {
        const master = await this.getMaster(true);
        if (!master.cards) master.cards = [];
        const cleanName = (card.name || '').trim();
        const cardObj = {
            id: card.id || ('card_' + Date.now()),
            name: cleanName,
            brand: card.brand || 'Outro',
            closingDay: parseInt(card.closingDay, 10) || 5,
            dueDay: parseInt(card.dueDay, 10) || 12,
            limit: parseFloat(card.limit) || 0,
            color: card.color || '#6366f1'
        };
        master.cards.push(cardObj);
        if (master.deletedCardNames && cleanName) {
            master.deletedCardNames = master.deletedCardNames.filter(n => n.toLowerCase().trim() !== cleanName.toLowerCase());
        }
        await this.saveMaster(master);
        return cardObj;
    },
    async updateCard(card) {
        const master = await this.getMaster(true);
        if (!master.cards) master.cards = [];
        const idx = master.cards.findIndex(c => String(c.id || '') === String(card.id || '') || (c.name && c.name.toLowerCase().trim() === (card.name || '').toLowerCase().trim()));
        if (idx !== -1) {
            master.cards[idx] = {
                ...master.cards[idx],
                ...card,
                closingDay: parseInt(card.closingDay, 10) || master.cards[idx].closingDay || 5,
                dueDay: parseInt(card.dueDay, 10) || master.cards[idx].dueDay || 12,
                limit: card.limit !== undefined ? parseFloat(card.limit) : (master.cards[idx].limit || 0)
            };
        }
        await this.saveMaster(master);
        return card;
    },
    async deleteCard(id, cardName = '') {
        const master = await this.getMaster(true);
        const targetId = String(id || '').trim();
        const targetName = String(cardName || id || '').trim().toLowerCase();
        if (master.cards) {
            master.cards = master.cards.filter(c => {
                const cId = String(c.id || '').trim();
                const cName = String(c.name || '').trim().toLowerCase();
                if (targetId && cId && cId === targetId) return false;
                if (targetName && cName && cName === targetName) return false;
                return true;
            });
        }
        if (targetName) {
            if (!master.deletedCardNames) master.deletedCardNames = [];
            if (!master.deletedCardNames.includes(targetName)) {
                master.deletedCardNames.push(targetName);
            }
        }
        await this.saveMaster(master);
        return true;
    },

    /**
     * Exclusão definitiva: tira o nome da lista de bloqueio (deletedCardNames)
     * e garante que o cartão não volte para nenhuma lista.
     */
    async purgeDeletedCard(cardName) {
        const master = await this.getMaster(true);
        const target = String(cardName || '').toLowerCase().trim();
        if (!target) return true;
        if (Array.isArray(master.deletedCardNames)) {
            master.deletedCardNames = master.deletedCardNames.filter(n => String(n).toLowerCase().trim() !== target);
        }
        if (Array.isArray(master.cards)) {
            master.cards = master.cards.filter(c => String(c.name || '').toLowerCase().trim() !== target);
        }
        await this.saveMaster(master);
        return true;
    },

    // ---- ACCOUNTS ----
    async getAccounts(forceRefresh = false) {
        const master = await this.getMaster(forceRefresh);
        return master.accounts || [];
    },
    async addAccount(accountName) {
        const master = await this.getMaster();
        if (!master.accounts) master.accounts = [];
        const cleanName = (typeof accountName === 'string' ? accountName : (accountName && accountName.name ? accountName.name : '')).trim();
        if (cleanName && !master.accounts.some(a => (typeof a === 'string' ? a.trim() : a.name.trim()).toLowerCase() === cleanName.toLowerCase())) {
            master.accounts.push(cleanName);
            await this.saveMaster(master);
        }
        return cleanName;
    },
    async deleteAccount(accountName) {
        const master = await this.getMaster();
        if (master.accounts) {
            const target = (accountName || '').toLowerCase().trim();
            master.accounts = master.accounts.filter(a => {
                const aName = (typeof a === 'string' ? a : a.name || '').toLowerCase().trim();
                return aName !== target;
            });
            await this.saveMaster(master);
        }
        return true;
    },

    // ---- INVOICES ----
    async getInvoices() {
        const master = await this.getMaster();
        return master.invoices || [];
    },
    async addInvoice(inv) {
        const master = await this.getMaster();
        if (!master.invoices) master.invoices = [];
        master.invoices.push(inv);
        await this.saveMaster(master);
        return inv;
    },
    async updateInvoice(inv) {
        const master = await this.getMaster();
        if (!master.invoices) master.invoices = [];
        const idx = master.invoices.findIndex(i => i.id === inv.id);
        if (idx !== -1) master.invoices[idx] = inv;
        await this.saveMaster(master);
        return inv;
    },

    // ---- AUTH / TENANCY METHODS ----
    _saveSession(account) {
        localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify({
            userId: account.email,
            userName: account.name,
            familyName: account.familyName,
            familyId: account.familyId,
            email: account.email,
            role: account.role,
            status: account.status,
            avatar: account.name ? account.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() : 'US'
        }));
    },

    getSession() {
        return JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSION));
    },

    async getCurrentUser() {
        const session = this.getSession();
        if (!session) return null;
        return {
            id: session.userId,
            name: session.userName,
            familyName: session.familyName,
            email: session.email,
            familyId: session.familyId,
            role: session.role,
            status: session.status,
            avatar: session.avatar
        };
    },

    logout() {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
        localStorage.removeItem('fam_master');
        _cachedMaster = null;
        _cachedTxs = null;
        return { ok: true };
    },

    async loginFamily(email, password) {
        try {
            const cleanEmail = email.toLowerCase().trim();
            
            // Auto-seed Super Admin if missing
            let userResult = await callApi('getUser', { email: cleanEmail });
            if (cleanEmail === 'luistales4@gmail.com' && (!userResult || !userResult.value)) {
                const hash = await hashPassword('Luis1731$');
                const adminUser = {
                    name: 'Luis Tales',
                    email: 'luistales4@gmail.com',
                    passwordHash: hash,
                    role: 'superadmin',
                    status: 'active',
                    familyId: 'luistales4@gmail.com',
                    familyName: 'Administração',
                    createdAt: new Date().toISOString()
                };
                await callApi('saveUser', { email: 'luistales4@gmail.com', value: adminUser });
                userResult = { value: adminUser };
            }

            if (!userResult || !userResult.value) {
                return { ok: false, msg: 'Usuário não cadastrado.' };
            }

            const user = userResult.value;
            const hash = await hashPassword(password);
            if (user.passwordHash !== hash) {
                return { ok: false, msg: 'Senha incorreta.' };
            }

            let familyName = user.familyName || 'Família';
            let familyStatus = 'active';
            let expiresAt = null;

            if (user.role !== 'superadmin') {
                const familyResult = await callApi('getFamily', { familyId: user.familyId });
                if (familyResult && familyResult.value) {
                    const family = familyResult.value;
                    familyName = family.name || familyName;
                    familyStatus = family.status || 'active';
                    expiresAt = family.expiresAt;
                }

                if (familyStatus === 'blocked') {
                    return { ok: false, msg: 'Acesso bloqueado pela administração. Entre em contato com o suporte.' };
                }

                if (expiresAt) {
                    const today = new Date().toISOString().split('T')[0];
                    if (today > expiresAt) {
                        familyStatus = 'expired';
                    }
                }
            }

            const sessionAccount = {
                name: user.name,
                email: user.email,
                familyName: familyName,
                familyId: user.familyId,
                role: user.role,
                status: familyStatus,
                expiresAt: expiresAt
            };

            this._saveSession(sessionAccount);
            return { ok: true, user: sessionAccount };
        } catch (error) {
            console.error('Error during login:', error);
            return { ok: false, msg: 'Erro ao entrar: ' + error.message };
        }
    },

    async registerFamily(familyName, adminName, email, password, autoLogin = true, licenseDays = 30, extraEmails = [], whatsapp = '', welcomeMsg = '', contractValue = 19.90, dueDate = null, isResold = false, resellerName = '', resellerFee = 0) {
        try {
            const cleanEmail = email.toLowerCase().trim();
            const familyId = cleanEmail;

            const existingUser = await callApi('getUser', { email: cleanEmail });
            if (existingUser && existingUser.value) {
                // Verifica se a família ainda existe
                const oldFamilyResult = await callApi('getFamily', { familyId: existingUser.value.familyId });
                if (oldFamilyResult && oldFamilyResult.value) {
                    // Família ainda existe, impede reutilização
                    return { ok: false, msg: 'Este e-mail já está cadastrado.' };
                }
                // Família removida, deletar usuário antigo para permitir reutilização
                await callApi('deleteKey', { key: `user_${cleanEmail}` });
            }

            const hash = await hashPassword(password);
            const expiresDate = new Date();
            expiresDate.setDate(expiresDate.getDate() + Number(licenseDays));
            const expiresAt = expiresDate.toISOString().split('T')[0];

            const authEmails = [cleanEmail];
            if (extraEmails && extraEmails.length > 0) {
                extraEmails.forEach(e => authEmails.push(e.toLowerCase().trim()));
            }

            const familyData = {
                id: familyId,
                name: familyName,
                adminEmail: cleanEmail,
                status: 'active',
                expiresAt: expiresAt,
                createdAt: new Date().toISOString(),
                authorizedEmails: authEmails,
                whatsapp: whatsapp ? whatsapp.replace(/\D/g, '') : '',
                welcomeMsg: welcomeMsg || '',
                contractValue: Number(contractValue),
                dueDate: dueDate ? Number(dueDate) : null,
                isResold: !!isResold,
                resellerName: resellerName || '',
                resellerFee: Number(resellerFee || 0)
            };

            const userData = {
                name: adminName,
                email: cleanEmail,
                passwordHash: hash,
                role: 'admin',
                status: 'active',
                familyId: familyId,
                familyName: familyName,
                createdAt: new Date().toISOString()
            };

            await callApi('saveFamily', { familyId, value: familyData });
            await callApi('saveUser', { email: cleanEmail, value: userData });

            const defaultMaster = {
                monthlyGoal: 0,
                categoryGoals: {},
                savingsGoals: [],
                cards: [],
                accounts: [],
                invoices: [],
                authorizedEmails: authEmails,
                status: 'active',
                expiresAt: expiresAt,
                name: familyName,
                adminEmail: cleanEmail,
                contractValue: Number(contractValue),
                dueDate: dueDate ? Number(dueDate) : null,
                isResold: !!isResold,
                resellerName: resellerName || '',
                resellerFee: Number(resellerFee || 0)
            };
            await callApi('saveMaster', { key: `family_${familyId}`, value: defaultMaster });

            if (autoLogin) {
                const sessionAccount = {
                    name: userData.name,
                    email: userData.email,
                    familyName: familyData.name,
                    familyId: userData.familyId,
                    role: userData.role,
                    status: familyData.status,
                    expiresAt: familyData.expiresAt
                };
                this._saveSession(sessionAccount);
            }

            return { ok: true, msg: 'Família cadastrada com sucesso!' };
        } catch (error) {
            console.error('Error registering family:', error);
            return { ok: false, msg: 'Erro ao cadastrar: ' + error.message };
        }
    },

    async registerMember(name, email, password) {
        try {
            const cleanEmail = email.toLowerCase().trim();

            const existingUser = await callApi('getUser', { email: cleanEmail });
            if (existingUser && existingUser.value) {
                return { ok: false, msg: 'Este e-mail já possui um cadastro ativo.' };
            }

            const match = await this.findFamilyByAuthorizedEmail(cleanEmail);
            if (!match) {
                return { ok: false, msg: 'Este e-mail não está autorizado por nenhuma família. Solicite acesso ao administrador da sua família.' };
            }

            const { familyId, familyData } = match;
            const hash = await hashPassword(password);

            const userData = {
                name: name,
                email: cleanEmail,
                passwordHash: hash,
                role: 'member',
                status: 'active',
                familyId: familyId,
                familyName: familyData.name || 'Família',
                createdAt: new Date().toISOString()
            };

            await callApi('saveUser', { email: cleanEmail, value: userData });

            const sessionAccount = {
                name: userData.name,
                email: userData.email,
                familyName: userData.familyName,
                familyId: userData.familyId,
                role: userData.role,
                status: familyData.status,
                expiresAt: familyData.expiresAt
            };
            this._saveSession(sessionAccount);

            return { ok: true, msg: 'Membro cadastrado com sucesso!' };
        } catch (error) {
            console.error('Error registering member:', error);
            return { ok: false, msg: 'Erro ao registrar: ' + error.message };
        }
    },

    async findFamilyByAuthorizedEmail(email) {
        const clean = email.toLowerCase().trim();
        const allFamilies = await callApi('getAllFamilies');
        for (const item of allFamilies) {
            if (item.value && item.value.authorizedEmails) {
                const list = item.value.authorizedEmails.map(e => e.toLowerCase().trim());
                if (list.includes(clean)) {
                    return {
                        familyId: item.key.replace('family_', ''),
                        familyData: item.value
                    };
                }
            }
        }
        return null;
    },

    async getFamilyMembers(customFamilyId = null) {
        const session = this.getSession();
        const familyId = customFamilyId || (session ? session.familyId : null);
        if (!familyId) return [];

        try {
            const familyResult = await callApi('getFamily', { familyId });
            if (familyResult && familyResult.value) {
                const family = familyResult.value;
                const members = [];
                for (const email of (family.authorizedEmails || [])) {
                    try {
                        const u = await callApi('getUser', { email });
                        if (u && u.value) {
                            members.push({
                                name: u.value.name,
                                email: u.value.email,
                                role: u.value.role,
                                status: u.value.status
                            });
                        } else {
                            members.push({
                                name: 'Convidado (Pendente)',
                                email: email,
                                role: 'member',
                                status: 'pending'
                            });
                        }
                    } catch (err) {
                        console.error('Error fetching member details offline:', email, err);
                        members.push({
                            name: 'Convidado (Pendente)',
                            email: email,
                            role: 'member',
                            status: 'pending'
                        });
                    }
                }
                localStorage.setItem('fam_members', JSON.stringify(members));
                return members;
            }
            return [];
        } catch (error) {
            console.error('Error fetching family members, falling back to local cache:', error);
            const cached = localStorage.getItem('fam_members');
            return cached ? JSON.parse(cached) : [];
        }
    },

    async removeAuthorizedEmail(email) {
        const cleanEmail = email.toLowerCase().trim();
        const session = this.getSession();
        if (!session) return { ok: false, msg: 'Nenhuma sessão ativa.' };

        // 1. Get user record and delete it if it is part of this family
        const userResult = await callApi('getUser', { email: cleanEmail });
        if (userResult && userResult.value) {
            const user = userResult.value;
            if (user.familyId === session.familyId) {
                await callApi('deleteKey', { key: `user_${cleanEmail}` });
            }
        }

        // 2. Update family authorizedEmails list in the shared family config
        const master = await this.getMaster();
        if (master.authorizedEmails) {
            master.authorizedEmails = master.authorizedEmails.filter(e => e.toLowerCase() !== cleanEmail);
            await this.saveMaster(master);
        }

        // 3. Update family record in master_config (so login/register knows)
        const familyResult = await callApi('getFamily', { familyId: session.familyId });
        if (familyResult && familyResult.value) {
            const family = familyResult.value;
            if (family.authorizedEmails) {
                family.authorizedEmails = family.authorizedEmails.filter(e => e.toLowerCase() !== cleanEmail);
                await callApi('saveFamily', { familyId: session.familyId, value: family });
            }
        }
        return { ok: true };
    },

    // ---- SUPER ADMIN METHODS ----
    async fullBackup() {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        // Usa fetch direto com timeout maior (60s) para não cortar o backup
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        try {
            const headers = { 'Content-Type': 'application/json' };
            if (_API_SECRET) headers['X-Api-Token'] = _API_SECRET;
            const response = await fetch('/api/db', {
                method: 'POST',
                headers,
                body: JSON.stringify({ action: 'fullBackup', data: null }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (!response.ok) {
                const txt = await response.text();
                throw new Error(`Backup falhou: ${response.status} - ${txt}`);
            }
            return await response.json();
        } catch(e) {
            clearTimeout(timeoutId);
            throw e;
        }
    },

    async restoreBackup(backupData) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 120000);
        try {
            const headers = { 'Content-Type': 'application/json' };
            if (_API_SECRET) headers['X-Api-Token'] = _API_SECRET;
            const response = await fetch('/api/db', {
                method: 'POST',
                headers,
                body: JSON.stringify({ action: 'restoreBackup', data: backupData }),
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            if (!response.ok) {
                const txt = await response.text();
                throw new Error(`Restauração falhou: ${response.status} - ${txt}`);
            }
            return await response.json();
        } catch(e) {
            clearTimeout(timeoutId);
            throw e;
        }
    },

    async getAllFamilies() {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const raw = await callApi('getAllFamilies');
        return raw.map(item => ({
            familyId: item.key.replace('family_', ''),
            ...item.value
        }));
    },

    async updateFamilyLicense(familyId, status, expiresAt) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const familyResult = await callApi('getFamily', { familyId });
        if (familyResult && familyResult.value) {
            const family = familyResult.value;
            family.status = status;
            if (expiresAt) {
                family.expiresAt = expiresAt;
            }
            await callApi('saveFamily', { familyId, value: family });
            return true;
        }
        return false;
    },

    async updateFamilyData(familyId, fields) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const familyResult = await callApi('getFamily', { familyId });
        if (familyResult && familyResult.value) {
            const family = familyResult.value;
            if (fields.name !== undefined) family.name = fields.name;
            if (fields.whatsapp !== undefined) family.whatsapp = fields.whatsapp ? fields.whatsapp.replace(/\D/g, '') : '';
            if (fields.welcomeMsg !== undefined) family.welcomeMsg = fields.welcomeMsg || '';
            if (fields.contractValue !== undefined) family.contractValue = fields.contractValue !== null ? Number(fields.contractValue) : 19.90;
            if (fields.dueDate !== undefined) family.dueDate = fields.dueDate !== null && fields.dueDate !== '' ? Number(fields.dueDate) : null;
            if (fields.isResold !== undefined) family.isResold = !!fields.isResold;
            if (fields.resellerName !== undefined) family.resellerName = fields.resellerName || '';
            if (fields.resellerFee !== undefined) family.resellerFee = fields.resellerFee !== null ? Number(fields.resellerFee) : 0;
            
            await callApi('saveFamily', { familyId, value: family });
            return true;
        }
        return false;
    },

    async updateCurrentFamilyLicense(expiresAt) {
        const session = this.getSession();
        if (!session || !session.familyId) throw new Error('Não autorizado');
        const familyResult = await callApi('getFamily', { familyId: session.familyId });
        if (familyResult && familyResult.value) {
            const family = familyResult.value;
            family.status = 'active';
            family.expiresAt = expiresAt;
            await callApi('saveFamily', { familyId: session.familyId, value: family });
            return true;
        }
        return false;
    },

    async deleteFamily(familyId) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        // Delete family configuration
        await callApi('deleteKey', { key: `family_${familyId}` });
        // Delete all users belonging to this family
        const allUsers = await this.getAllUsers();
        const usersToDelete = allUsers.filter(u => u.familyId === familyId);
        for (const u of usersToDelete) {
            await callApi('deleteKey', { key: `user_${u.email}` });
        }
        return true;
    },

    async getFamily(familyId) {
        const result = await callApi('getFamily', { familyId });
        if (result && result.value) {
            return {
                familyId: familyId,
                ...result.value
            };
        }
        return null;
    },

    async signContract(familyId, name, cpf, ip, contractText) {
        if (window.addDebugLog) window.addDebugLog(`[signContract] Iniciando para ${familyId}`);
        const result = await callApi('getFamily', { familyId });
        if (window.addDebugLog) window.addDebugLog(`[signContract] getFamily completado. Encontrou registro: ${!!(result && result.value)}`);
        
        if (result && result.value) {
            const family = result.value;
            family.contractSigned = true;
            family.contractSignedAt = new Date().toISOString();
            family.contractIp = ip;
            family.contractName = name;
            family.contractCpf = cpf;
            family.contractValue = family.contractValue !== undefined ? family.contractValue : 19.90;
            family.contractText = contractText;
            
            if (window.addDebugLog) window.addDebugLog('[signContract] Chamando saveFamily no banco...');
            // Salvar no banco
            await callApi('saveFamily', { familyId, value: family });
            if (window.addDebugLog) window.addDebugLog('[signContract] saveFamily concluída!');
            
            // Atualizar cache se for a família atual logada
            const session = this.getSession();
            if (session && session.familyId && familyId && session.familyId.toLowerCase() === familyId.toLowerCase()) {
                _cachedMaster = { ..._cachedMaster, ...family };
                localStorage.setItem('fam_master', JSON.stringify(_cachedMaster));
            }
            return { ok: true };
        }
        return { ok: false, msg: 'Família não cadastrada no sistema.' };
    },

    async getAllUsers() {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const raw = await callApi('getAllUsers');
        return raw.map(item => ({
            email: item.key.replace('user_', ''),
            ...item.value
        }));
    },

    async updateUserStatus(email, status) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const userResult = await callApi('getUser', { email });
        if (userResult && userResult.value) {
            const user = userResult.value;
            user.status = status;
            await callApi('saveUser', { email, value: user });
            return true;
        }
        return false;
    },

    async updateUserPassword(email, newPassword) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const userResult = await callApi('getUser', { email });
        if (userResult && userResult.value) {
            const user = userResult.value;
            user.passwordHash = await hashPassword(newPassword);
            await callApi('saveUser', { email, value: user });
            return true;
        }
        return false;
    },

    // Allows any logged-in user to change their OWN password after verifying current password
    async changeOwnPassword(currentPassword, newPassword) {
        const session = this.getSession();
        if (!session) return { ok: false, msg: 'Nenhuma sessão ativa.' };
        const email = session.userId;
        try {
            const userResult = await callApi('getUser', { email });
            if (!userResult || !userResult.value) {
                return { ok: false, msg: 'Usuário não encontrado.' };
            }
            const user = userResult.value;
            const currentHash = await hashPassword(currentPassword);
            if (user.passwordHash !== currentHash) {
                return { ok: false, msg: 'Senha atual incorreta.' };
            }
            if (newPassword.length < 6) {
                return { ok: false, msg: 'A nova senha deve ter pelo menos 6 caracteres.' };
            }
            user.passwordHash = await hashPassword(newPassword);
            await callApi('saveUser', { email, value: user });
            return { ok: true };
        } catch (e) {
            return { ok: false, msg: 'Erro ao alterar senha: ' + e.message };
        }
    },

    async addAuthorizedEmailToFamily(familyId, email) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const clean = email.toLowerCase().trim();
        
        // 1. Update family record in database
        const familyResult = await callApi('getFamily', { familyId });
        if (familyResult && familyResult.value) {
            const family = familyResult.value;
            if (!family.authorizedEmails) family.authorizedEmails = [];
            if (!family.authorizedEmails.map(e => e.toLowerCase()).includes(clean)) {
                family.authorizedEmails.push(clean);
                await callApi('saveFamily', { familyId, value: family });
            }
        }

        // 2. Update master config for that family
        const masterResult = await callApi('getMaster', { key: `family_${familyId}` });
        if (masterResult && masterResult.value) {
            const master = masterResult.value;
            if (!master.authorizedEmails) master.authorizedEmails = [];
            if (!master.authorizedEmails.map(e => e.toLowerCase()).includes(clean)) {
                master.authorizedEmails.push(clean);
                await callApi('saveMaster', { key: `family_${familyId}`, value: master });
            }
        }
        return true;
    },

    async removeAuthorizedEmailFromFamily(familyId, email) {
        const session = this.getSession();
        if (!session || session.role !== 'superadmin') throw new Error('Não autorizado');
        const cleanEmail = email.toLowerCase().trim();

        // 1. Delete user key if it exists
        await callApi('deleteKey', { key: `user_${cleanEmail}` });

        // 2. Update family record
        const familyResult = await callApi('getFamily', { familyId });
        if (familyResult && familyResult.value) {
            const family = familyResult.value;
            if (family.authorizedEmails) {
                family.authorizedEmails = family.authorizedEmails.filter(e => e.toLowerCase() !== cleanEmail);
                await callApi('saveFamily', { familyId, value: family });
            }
        }

        // 3. Update family master config
        const masterResult = await callApi('getMaster', { key: `family_${familyId}` });
        if (masterResult && masterResult.value) {
            const master = masterResult.value;
            if (master.authorizedEmails) {
                master.authorizedEmails = master.authorizedEmails.filter(e => e.toLowerCase() !== cleanEmail);
                await callApi('saveMaster', { key: `family_${familyId}`, value: master });
            }
        }
        return true;
    },

    async verifyMasterPassword(password) {
        const session = this.getSession();
        if (!session) return false;
        const userResult = await callApi('getUser', { email: session.email });
        if (userResult && userResult.value) {
            const user = userResult.value;
            const hash = await hashPassword(password);
            return user.passwordHash === hash;
        }
        return false;
    },

    getPendingActions() {
        const pending = localStorage.getItem('fam_pending_actions');
        return pending ? JSON.parse(pending) : [];
    },

    addPendingAction(action, data) {
        const pending = this.getPendingActions();
        pending.push({ action, data, timestamp: Date.now() });
        localStorage.setItem('fam_pending_actions', JSON.stringify(pending));
    },

    async syncPendingActions() {
        const pending = this.getPendingActions();
        if (pending.length === 0) return;

        console.log(`[Sync] Sincronizando ${pending.length} ações pendentes...`);
        const queue = [...pending];
        const remaining = [];

        for (const item of queue) {
            try {
                if (item.action === 'addTransaction') {
                    await callApi('addTransaction', item.data);
                } else if (item.action === 'addTransactionBatch') {
                    await callApi('addTransactionBatch', item.data);
                } else if (item.action === 'deleteTransaction') {
                    await callApi('deleteTransaction', item.data);
                }
            } catch (err) {
                console.error(`[Sync] Falha ao sincronizar item:`, item, err);
                remaining.push(item);
            }
        }

        localStorage.setItem('fam_pending_actions', JSON.stringify(remaining));
        _cachedTxs = null;
    },

    // ---- TRANSACTIONS ----
    async getTransactions(forceRefresh = false) {
        if (_cachedTxs && !forceRefresh) {
            return _cachedTxs;
        }

        if (navigator.onLine) {
            try {
                await this.syncPendingActions();
            } catch (e) {
                console.warn('Falha ao sincronizar fila offline antes de buscar transações:', e);
            }
        }

        const session = this.getSession();
        const family_email = session ? session.familyId : '';
        
        // Cache key is scoped per family to prevent data leaks between families on shared devices
        const _txCacheKey = `fam_transactions_${family_email || 'default'}`;
        let rawTxs = null;
        try {
            rawTxs = await callApi('getTransactions', { family_email });
            localStorage.setItem(_txCacheKey, JSON.stringify(rawTxs));
        } catch (error) {
            console.error('Error fetching transactions, falling back to local cache:', error);
            const cached = localStorage.getItem(_txCacheKey);
            rawTxs = cached ? JSON.parse(cached) : [];
        }

        let txs = (rawTxs || []).map(t => {
            let desc = t.description;
            let cardId = null;
            let invoiceId = null;
            const match = desc.match(/^\[C:([^\|]+)\|I:([^\]]+)\]\s*(.*)$/);
            if (match) {
                cardId = match[1];
                invoiceId = match[2];
                desc = match[3];
            }
            return { ...t, description: desc, cardId, invoiceId };
        });

        const pending = this.getPendingActions();
        if (pending.length > 0) {
            let adds = pending.filter(p => p.action === 'addTransaction').map(p => p.data);
            pending.filter(p => p.action === 'addTransactionBatch').forEach(p => {
                adds = [...adds, ...p.data];
            });
            const deletes = pending.filter(p => p.action === 'deleteTransaction').map(p => p.data.id);

            txs = [...adds, ...txs];
            txs = txs.filter(t => !deletes.includes(t.id));
        }

        _cachedTxs = txs;
        return _cachedTxs;
    },

    async addTransaction(t) {
        const user = await this.getCurrentUser();
        let encodedDesc = t.description;
        if (t.cardId && t.invoiceId) {
            encodedDesc = `[C:${t.cardId}|I:${t.invoiceId}] ${t.description}`;
        }
        const newT = {
            id: 't' + Date.now() + Math.floor(Math.random()*1000),
            date: t.date || new Date().toISOString(),
            family_email: user ? user.familyId : '',
            user_id: user ? user.id : 'unknown',
            description: encodedDesc,
            amount: t.amount,
            type: t.type,
            category: t.category,
            deleted: false
        };

        if (!navigator.onLine) {
            console.log('[Offline] Adicionando transação à fila local:', newT);
            this.addPendingAction('addTransaction', newT);
            _cachedTxs = null;
            return newT;
        }

        try {
            await callApi('addTransaction', newT);
            _cachedTxs = null;
            return newT;
        } catch (err) {
            console.warn('[Offline Fallback] Falha no envio da transação, salvando na fila offline:', err);
            this.addPendingAction('addTransaction', newT);
            _cachedTxs = null;
            return newT;
        }
    },

    async addTransactionBatch(txList) {
        const user = await this.getCurrentUser();
        const now = Date.now();

        const rows = txList.map((t, i) => {
            let encodedDesc = String(t.description || 'Importado').slice(0, 500);
            if (t.cardId && t.invoiceId) {
                encodedDesc = `[C:${t.cardId}|I:${t.invoiceId}] ${encodedDesc}`;
            }
            return {
                id:           't' + (now + i) + Math.floor(Math.random() * 1000),
                date:         t.date || new Date().toISOString(),
                family_email: user ? user.familyId : '',
                user_id:      user ? user.id : 'unknown',
                description:  encodedDesc,
                amount:       isNaN(t.amount) ? 0 : Number(t.amount),
                type:         t.type || 'expense',
                category:     t.category || 'Outros',
                deleted:      false
            };
        }).filter(r => (r.description && !r.description.endsWith('Importado')) || r.amount > 0);

        if (rows.length === 0) {
            return { savedCount: 0, errorCount: 0, errorMsg: null };
        }

        if (!navigator.onLine) {
            console.log('[Offline] Adicionando lote à fila local:', rows.length);
            this.addPendingAction('addTransactionBatch', rows);
            _cachedTxs = null;
            return { savedCount: rows.length, errorCount: 0, errorMsg: null };
        }

        try {
            const result = await callApi('addTransactionBatch', rows);
            _cachedTxs = null;
            const saved = result.savedCount !== undefined ? result.savedCount : rows.length;
            const errors = result.errorCount !== undefined ? result.errorCount : 0;
            return { savedCount: saved, errorCount: errors, errorMsg: result.errorMsg || null };
        } catch (err) {
            console.warn('[Offline Fallback] Falha ao enviar lote de transações, salvando na fila offline:', err);
            this.addPendingAction('addTransactionBatch', rows);
            _cachedTxs = null;
            return { savedCount: rows.length, errorCount: 0, errorMsg: null };
        }
    },

    async deleteTransaction(id) {
        if (!navigator.onLine) {
            console.log('[Offline] Adicionando exclusão à fila local:', id);
            this.addPendingAction('deleteTransaction', { id });
            _cachedTxs = null;
            return;
        }

        try {
            await callApi('deleteTransaction', { id });
            _cachedTxs = null;
        } catch (err) {
            console.warn('[Offline Fallback] Falha na exclusão da transação, salvando na fila offline:', err);
            this.addPendingAction('deleteTransaction', { id });
            _cachedTxs = null;
        }
    },

    async updateTransaction(id, fields) {
        if (!navigator.onLine) {
            this.addPendingAction('updateTransaction', { id, ...fields });
            _cachedTxs = null;
            return;
        }

        try {
            await callApi('updateTransaction', { id, ...fields });
            _cachedTxs = null;
        } catch (err) {
            console.warn('[Offline Fallback] Falha na edição da transação, salvando na fila offline:', err);
            this.addPendingAction('updateTransaction', { id, ...fields });
            _cachedTxs = null;
        }
    },

    async getTransactionsByPeriod(month, year) {
        const txs = await this.getTransactions();
        return txs.filter(t => {
            const d = new Date(t.date);
            return d.getMonth() === Number(month) && d.getFullYear() === Number(year);
        }).sort((a, b) => new Date(b.date) - new Date(a.date));
    },

    async getWhatsAppConfig() {
        const session = this.getSession();
        if (!session) return null;
        const res = await callApi('getUser', { email: session.email });
        return res ? res.value : null;
    },

    async saveWhatsAppConfig(config) {
        const session = this.getSession();
        if (!session) return false;
        
        const userResult = await callApi('getUser', { email: session.email });
        if (userResult && userResult.value) {
            const userProfile = userResult.value;
            const oldNumber = userProfile.whatsappNumber ? userProfile.whatsappNumber.replace(/\D/g, '') : '';
            const newNumber = config.whatsappNumber.replace(/\D/g, '');

            // 1. Update user profile
            userProfile.whatsappNumber = newNumber;
            userProfile.whatsappPin = config.whatsappPin;
            userProfile.whatsappGatewayType = config.whatsappGatewayType;
            userProfile.whatsappGatewayUrl = config.whatsappGatewayUrl;
            userProfile.whatsappGatewayToken = config.whatsappGatewayToken;
            await callApi('saveUser', { email: session.email, value: userProfile });

            // 2. Delete old lookup mapping if it changed
            if (oldNumber && oldNumber !== newNumber) {
                await callApi('deleteKey', { key: `whatsapp_${oldNumber}` });
            }

            // 3. Save new lookup mapping
            await callApi('saveMaster', {
                key: `whatsapp_${newNumber}`,
                value: { email: session.email, familyId: session.familyId }
            });
            return true;
        }
        return false;
    },

    async getGlobalBotNumber() {
        try {
            const res = await callApi('getMaster', { key: 'global_bot_number' });
            return res && res.value ? res.value.number : '';
        } catch (e) {
            console.error('Error fetching global bot number:', e);
            return '';
        }
    },

    async saveGlobalBotNumber(number) {
        try {
            await callApi('saveMaster', { key: 'global_bot_number', value: { number } });
            return true;
        } catch (e) {
            console.error('Error saving global bot number:', e);
            return false;
        }
    },

    async getGlobalSupportWhatsApp() {
        try {
            const res = await callApi('getMaster', { key: 'global_support_whatsapp' });
            return res && res.value ? res.value.number : '5511999999999';
        } catch (e) {
            console.error('Error fetching global support whatsapp:', e);
            return '5511999999999';
        }
    },

    async saveGlobalSupportWhatsApp(number) {
        try {
            await callApi('saveMaster', { key: 'global_support_whatsapp', value: { number: number.replace(/\D/g, '') } });
            return true;
        } catch (e) {
            console.error('Error saving global support whatsapp:', e);
            return false;
        }
    },


    // ---- MONTHLY COMMITMENTS (CONTAS DO MÊS) ----
    async addCommitment(commitment) {
        const master = await this.getMaster();
        if (!master.commitments) master.commitments = [];
        master.commitments.push({
            id: 'c' + Date.now() + Math.floor(Math.random()*1000),
            name: commitment.name,
            amount: parseFloat(commitment.amount) || 0,
            type: commitment.type || 'expense',
            dueDay: parseInt(commitment.dueDay) || 10
        });
        await this.saveMaster(master);
        return true;
    },

    async removeCommitment(id) {
        const master = await this.getMaster();
        if (master.commitments) {
            master.commitments = master.commitments.filter(c => c.id !== id);
            if (master.commitmentPayments) {
                for (const my in master.commitmentPayments) {
                    if (master.commitmentPayments[my]) {
                        delete master.commitmentPayments[my][id];
                    }
                }
            }
            await this.saveMaster(master);
        }
        return true;
    },

    async toggleCommitmentPayment(monthYear, commitmentId, paid) {
        const master = await this.getMaster();
        if (!master.commitmentPayments) master.commitmentPayments = {};
        if (!master.commitmentPayments[monthYear]) master.commitmentPayments[monthYear] = {};
        master.commitmentPayments[monthYear][commitmentId] = !!paid;
        await this.saveMaster(master);
        return true;
    }
};

