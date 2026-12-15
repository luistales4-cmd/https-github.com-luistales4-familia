import { db } from './db.js';
import { supabase } from './supabaseClient.js';
import { renderInvestmentsView } from './investments.js';
import { invoiceCycle, displayCycle, bestPurchaseDay, buildInvoices, settleInvoices, settleInvoicesPorCartao, monthKey, mesNome, keyFromMonthYear, MESES_CURTOS } from './invoice.js';

window.db = db;

// Função de log de depuração visual
window.addDebugLog = function(msg) {
    console.log(`[DEBUG] ${msg}`);
    const consoleEl = document.getElementById('contract-debug-console');
    if (consoleEl) {
        const time = new Date().toLocaleTimeString('pt-BR');
        consoleEl.textContent += `[${time}] ${msg}\n`;
        consoleEl.scrollTop = consoleEl.scrollHeight;
    }
};

// Capturador global de erros para depuração em mobile/WhatsApp
window.addEventListener('error', (event) => {
    const errorMsg = `[Erro JS] ${event.message} (${event.filename ? event.filename.split('/').pop() : ''}:${event.lineno})`;
    console.error(errorMsg);
    if (window.addDebugLog) window.addDebugLog(errorMsg);
    const errEl = document.getElementById('contract-error');
    if (errEl) {
        errEl.textContent = errorMsg;
        errEl.classList.remove('hidden');
        const submitBtn = document.querySelector('#contract-sign-form button[type="submit"]');
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = 'Assinar Contrato Digitalmente';
        }
    }
});

window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason ? (reason.message || String(reason)) : 'Erro de Promise';
    const errorMsg = `[Erro de Rede/Banco] ${msg}`;
    console.error(errorMsg);
    if (window.addDebugLog) window.addDebugLog(errorMsg);
    const errEl = document.getElementById('contract-error');
    if (errEl) {
        errEl.textContent = errorMsg;
        errEl.classList.remove('hidden');
        const submitBtn = document.querySelector('#contract-sign-form button[type="submit"]');
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = 'Assinar Contrato Digitalmente';
        }
    }
});

let categoryChart = null;
let cardCategoryChart = null;
let cardInvoiceTrendChart = null;
let dailyChart = null;
let dashCategoryChart = null;
let dashTrendChart = null;
let dashMonth = new Date().getMonth();
let dashYear  = new Date().getFullYear();
// Dia NÃO fixado: começa em "Todo o mês" para não esconder gastos.
// A pessoa escolhe o dia quando quiser.
let dashDay   = 'all';
let cardDay   = 'all';

// Nomes dos meses para o destaque do período
const NOMES_MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

// Preenche o seletor de dia conforme o mês/ano escolhidos
// Data de HOJE no fuso do aparelho, no formato do campo <input type="date">.
// new Date().toISOString() usa UTC: à noite no Brasil já é o dia seguinte, e o
// lançamento caía no dia errado.
function hojeISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function populateDayOptions(sel, mes, ano, valorAtual) {
    if (!sel) return;
    const dias = new Date(ano, mes + 1, 0).getDate();
    sel.innerHTML = '<option value="all">📅 Todo o mês</option>' +
        Array.from({ length: dias }, (_, i) => i + 1)
            .map(d => `<option value="${d}">📅 Dia ${d}</option>`).join('');
    // Se o dia escolhido existir no mês, mantém. Senão, cai no dia de HOJE (se existir no mês).
    const hoje = new Date();
    const diaHoje = String(hoje.getDate());
    let escolhido = String(valorAtual == null ? '' : valorAtual);
    if (escolhido === 'all') {
        sel.value = 'all';
        return;
    }
    if (!escolhido || Number(escolhido) < 1 || Number(escolhido) > dias) {
        escolhido = 'all';   // dia inválido no mês → mostra o mês inteiro, nunca esconde gastos
    }
    sel.value = escolhido;
}

// Atualiza o texto de destaque do período (ex.: "Dezembro de 2026 · Dia 14")
function atualizarDestaquePeriodo(idTexto, mes, ano, dia) {
    const el = document.getElementById(idTexto);
    if (!el) return;
    el.textContent = `${NOMES_MESES[mes]} de ${ano}` + (dia && dia !== 'all' ? ` · Dia ${dia}` : '');
}
let dashSelectedBank = 'all'; // 'all' ou nome de uma conta específica
let insightsMonth = new Date().getMonth();
let insightsYear  = new Date().getFullYear();
let cardMonth = new Date().getMonth();
let cardYear  = new Date().getFullYear();
let _selectedContractFamily = null;

document.addEventListener('DOMContentLoaded', () => {
    db.init();
    updateAppFlow();
    setupGlobalEvents();
    setupCloudStatus();
    setupGoalForm();
});

function setupCloudStatus() {
    const btn = document.getElementById('cloud-status-btn');
    if (!btn) return;
    
    const updateStatus = () => {
        if (navigator.onLine) {
            btn.classList.remove('offline');
            btn.classList.add('online');
            btn.innerHTML = '<i data-lucide="cloud"></i>';
            btn.title = 'Nuvem Conectada';
        } else {
            btn.classList.remove('online');
            btn.classList.add('offline');
            btn.innerHTML = '<i data-lucide="cloud-off"></i>';
            btn.title = 'Trabalhando Offline';
        }
        lucide.createIcons();
    };

    window.addEventListener('online', async () => {
        updateStatus();
        try {
            await db.syncPendingActions();
            await renderDashboard();
        } catch (e) {
            console.error('Erro ao sincronizar após voltar online:', e);
        }
    });
    window.addEventListener('offline', updateStatus);
    updateStatus();
}

function formatDateBR(dateStr) {
    if (!dateStr) return 'N/A';
    const parts = dateStr.split('-');
    if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    return dateStr;
}

function formatDateForInput(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length === 3) {
        return `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
    }
    return dateStr;
}

function parseDateInput(value) {
    if (!value) return null;
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return trimmed;
    }
    const match = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if (!match) return null;
    let day = Number(match[1]);
    let month = Number(match[2]);
    let year = Number(match[3]);
    if (year < 100) {
        year += 2000;
    }
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        return null;
    }
    return date.toISOString().split('T')[0];
}

function isLicenseAdmin(user) {
    return user && user.email && user.email.toLowerCase().trim() === 'luistales4@gmail.com';
}

async function updateSupportWhatsAppLinks() {
    let supportPhone = '5511999999999'; // default fallback
    try {
        const res = await db.getGlobalSupportWhatsApp();
        if (res) supportPhone = res;
    } catch (e) {
        console.warn('Erro ao carregar whatsapp de suporte global:', e);
    }
    
    // Update expired screen link
    const expiredLink = document.getElementById('expired-support-link');
    if (expiredLink) {
        expiredLink.href = `https://wa.me/${supportPhone}?text=Olá,%20gostaria%20de%20ativar/renovar%20minha%20licença%20do%20sistema%20Financeiro%20Família.`;
    }
    
    // Update warning banner link
    const warningLink = document.getElementById('license-warning-renew-link');
    if (warningLink) {
        warningLink.href = `https://wa.me/${supportPhone}?text=Olá,%20gostaria%20de%20renovar%20minha%20licença%20do%20sistema%20Financeiro%20Família.`;
    }
}

async function updateAppFlow() {
    // Verificar se há parâmetro contrato ou family na URL
    const urlParams = new URLSearchParams(window.location.search);
    const contratoParam = urlParams.get('contrato') || urlParams.get('family');
    if (contratoParam) {
        await showContractDirectly(contratoParam);
        return;
    }

    // Atualizar links de WhatsApp dinamicamente na inicialização
    await updateSupportWhatsAppLinks();

    let user = await db.getCurrentUser();
    let isExpiredOrBlocked = false;
    let freshExpiresAt = null;

    if (user && user.role !== 'superadmin') {
        try {
            // Force a fresh fetch of the master configuration to check status/expiresAt
            const master = await db.getMaster(true);
            freshExpiresAt = master.expiresAt || null;

            const todayStr = new Date().toISOString().split('T')[0];
            let currentStatus = master.status || 'active';
            
            // Check if expired (today >= expiresAt means it expires on that day)
            if (master.expiresAt && todayStr >= master.expiresAt) {
                currentStatus = 'expired';
            }

            // Sync with local session if status/expiration changed
            if (currentStatus !== user.status || master.expiresAt !== user.expiresAt) {
                user.status = currentStatus;
                user.expiresAt = master.expiresAt;
                
                const session = db.getSession();
                if (session) {
                    session.status = currentStatus;
                    session.expiresAt = master.expiresAt;
                    localStorage.setItem('fam_session', JSON.stringify(session));
                }
            }
            
            isExpiredOrBlocked = (currentStatus === 'expired' || currentStatus === 'blocked');
        } catch (e) {
            console.error('Erro ao sincronizar status da licença com o servidor:', e);
            freshExpiresAt = user.expiresAt || null;
            // Fallback: try to load a local license file (useful for offline / static deployments)
            try {
                const res = await fetch('/license.json', { cache: 'no-store' });
                if (res && res.ok) {
                    const lic = await res.json();
                    const todayStr = new Date().toISOString().split('T')[0];
                    let localStatus = lic.status || 'active';
                    if (lic.expiresAt && todayStr >= lic.expiresAt) localStatus = 'expired';
                    // sync to session user fields
                    user.status = localStatus;
                    user.expiresAt = lic.expiresAt || user.expiresAt;
                    freshExpiresAt = user.expiresAt;
                    user.familyId = lic.adminEmail || user.familyId;
                    isExpiredOrBlocked = (localStatus === 'expired' || localStatus === 'blocked');
                } else {
                    // final fallback to session state
                    isExpiredOrBlocked = (user.status === 'expired' || user.status === 'blocked');
                }
            } catch (fallbackErr) {
                console.warn('Fallback local license check falhou:', fallbackErr);
                isExpiredOrBlocked = (user.status === 'expired' || user.status === 'blocked');
            }
        }
    }

    const screenAuth = document.getElementById('screen-auth');
    const screenMain = document.getElementById('screen-main');
    const screenExpired = document.getElementById('screen-license-expired');
    const screenContract = document.getElementById('screen-contract');
    const masterBtn = document.getElementById('master-btn');
    const licenseCard = document.querySelector('.license-dashboard-card');
    const adminUser = isLicenseAdmin(user);

    if (masterBtn) {
        masterBtn.style.display = adminUser ? 'inline-flex' : 'none';
    }
    if (licenseCard) {
        licenseCard.style.display = adminUser ? 'block' : 'none';
    }

    if (isExpiredOrBlocked) {
        if (screenAuth) {
            screenAuth.classList.remove('active');
            screenAuth.classList.add('hidden');
        }
        if (screenMain) {
            screenMain.classList.remove('active');
            screenMain.classList.add('hidden');
        }
        if (screenExpired) {
            screenExpired.classList.remove('hidden');
            screenExpired.classList.add('active');
        }
        if (screenContract) {
            screenContract.classList.remove('active');
            screenContract.classList.add('hidden');
        }

        const expiredEmailEl = document.getElementById('expired-admin-email');
        if (expiredEmailEl) expiredEmailEl.textContent = user.familyId || user.email;

        const expiredDateEl = document.getElementById('expired-date-label');
        if (expiredDateEl) expiredDateEl.textContent = user.expiresAt ? formatDateBR(user.expiresAt) : 'Pendente';

        // Setup expired screen logout button
        const btnExpiredLogout = document.getElementById('btn-expired-logout');
        if (btnExpiredLogout) {
            btnExpiredLogout.onclick = () => {
                db.logout();
                location.reload();
            };
        }
    } else {
        if (screenExpired) {
            screenExpired.classList.add('hidden');
            screenExpired.classList.remove('active');
        }
        if (screenContract) {
            screenContract.classList.remove('active');
            screenContract.classList.add('hidden');
        }
        if (screenAuth) {
            screenAuth.classList.toggle('active', !user);
            screenAuth.classList.remove('hidden');
        }
        if (screenMain) {
            screenMain.classList.toggle('active', !!user);
            screenMain.classList.remove('hidden');
        }
        
        if (!user) {
            setupAuthForms();
        } else {
            initializeApp();

            // Check if license is expiring soon (<= 5 days) — use FRESH expiresAt from server
            let diffDays = null;
            const checkExpiresAt = freshExpiresAt || user.expiresAt;
            if (user.role !== 'superadmin' && checkExpiresAt) {
                try {
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);
                    const expParts = checkExpiresAt.split('-');
                    const expDate = new Date(Number(expParts[0]), Number(expParts[1]) - 1, Number(expParts[2]), 0, 0, 0);
                    const diffTime = expDate - today;
                    diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    
                    const banner = document.getElementById('license-warning-banner');
                    if (banner) {
                        if (diffDays >= 0 && diffDays <= 5) {
                            const dateLabel = document.getElementById('license-warning-date');
                            const daysLabel = document.getElementById('license-warning-days');
                            if (dateLabel) dateLabel.textContent = formatDateBR(checkExpiresAt);
                            if (daysLabel) daysLabel.textContent = diffDays;
                            banner.classList.remove('hidden');
                            // Show popup warning modal on every login
                            showLicenseWarningModal(diffDays, checkExpiresAt);
                        } else {
                            banner.classList.add('hidden');
                        }
                    }
                } catch (warnErr) {
                    console.error('Erro ao calcular aviso de vencimento:', warnErr);
                }
            } else {
                const banner = document.getElementById('license-warning-banner');
                if (banner) banner.classList.add('hidden');
            }
            updateLicenseDashboardCard(user, diffDays);

            // ══ Verificação periódica de licença (a cada 5 min) para bloqueio automático ══
            startPeriodicLicenseCheck();
        }
    }

    lucide.createIcons();
}

// ══════════════════════════════════════════════════════════════════
// VERIFICAÇÃO PERIÓDICA DE LICENÇA — bloqueio automático a cada 5 min
// ══════════════════════════════════════════════════════════════════
let _licenseCheckInterval = null;

function startPeriodicLicenseCheck() {
    if (_licenseCheckInterval) return; // já iniciado

    _licenseCheckInterval = setInterval(async () => {
        try {
            const session = db.getSession();
            if (!session || !session.familyId) return;

            // Superadmin não é bloqueado
            if (session.role === 'superadmin') return;

            // Busca dados frescos do servidor
            const master = await db.getMaster(true);
            if (!master) return;

            const todayStr = new Date().toISOString().split('T')[0];
            let currentStatus = master.status || 'active';

            if (master.expiresAt && todayStr >= master.expiresAt) {
                currentStatus = 'expired';
            }

            // ─── Bloqueio automático ───────────────────────────────────────
            if (currentStatus === 'expired' || currentStatus === 'blocked') {
                clearInterval(_licenseCheckInterval);
                _licenseCheckInterval = null;
                // Atualiza sessão local e recarrega o fluxo (mostra tela de expirado)
                const sess = db.getSession();
                if (sess) {
                    sess.status = currentStatus;
                    localStorage.setItem('fam_session', JSON.stringify(sess));
                }
                await updateAppFlow();
                return;
            }

            // ─── Aviso de vencimento próximo (≤ 5 dias) ───────────────────
            if (master.expiresAt) {
                const expParts = master.expiresAt.split('-');
                const expDate = new Date(Number(expParts[0]), Number(expParts[1]) - 1, Number(expParts[2]), 0, 0, 0);
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                const diffTime = expDate - today;
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                const banner = document.getElementById('license-warning-banner');
                if (banner) {
                    if (diffDays >= 0 && diffDays <= 5) {
                        const dateLabel = document.getElementById('license-warning-date');
                        const daysLabel = document.getElementById('license-warning-days');
                        if (dateLabel) dateLabel.textContent = formatDateBR(master.expiresAt);
                        if (daysLabel) daysLabel.textContent = diffDays;
                        banner.classList.remove('hidden');
                    } else {
                        banner.classList.add('hidden');
                    }
                }
            }
        } catch (err) {
            console.warn('[LicenseCheck] Erro na verificação periódica:', err);
        }
    }, 5 * 60 * 1000); // a cada 5 minutos
}

async function showLicenseWarningModal(diffDays, expiresAt) {
    // Remove any existing modal
    const existing = document.getElementById('modal-license-warning');
    if (existing) existing.remove();

    let supportPhone = '5511999999999'; // default fallback
    try {
        const res = await db.getGlobalSupportWhatsApp();
        if (res) supportPhone = res;
    } catch (e) {
        console.warn('Erro ao carregar whatsapp de suporte global:', e);
    }
    const waLink = `https://wa.me/${supportPhone}?text=Olá,%20gostaria%20de%20ativar/renovar%20minha%20licença%20do%20sistema%20Financeiro%20Família.`;

    const urgentColor = diffDays === 0 ? '#f43f5e' : diffDays <= 2 ? '#f59e0b' : '#38bdf8';
    const urgentIcon = diffDays === 0 ? 'alert-octagon' : 'alert-triangle';
    const daysText = diffDays === 0 ? 'VENCE HOJE!' : `Faltam <strong>${diffDays} dia${diffDays !== 1 ? 's' : ''}</strong>`;

    const overlay = document.createElement('div');
    overlay.id = 'modal-license-warning';
    overlay.style.cssText = `
        position: fixed; top: 0; left: 0; right: 0; bottom: 0; z-index: 9999;
        background: rgba(0,0,0,0.75); backdrop-filter: blur(12px);
        display: flex; align-items: center; justify-content: center; padding: 1.5rem;
    `;
    overlay.innerHTML = `
        <div style="background: linear-gradient(145deg, rgba(15,23,42,0.98), rgba(30,41,59,0.95)); border: 1px solid ${urgentColor}55; border-radius: 28px; padding: 2rem; max-width: 380px; width: 100%; box-shadow: 0 25px 60px rgba(0,0,0,0.6), 0 0 40px ${urgentColor}22; text-align: center; position: relative; overflow: hidden;">
            <div style="position: absolute; top: -40px; left: 50%; transform: translateX(-50%); width: 160px; height: 160px; background: radial-gradient(circle, ${urgentColor}22 0%, transparent 70%); pointer-events: none;"></div>
            <div style="width: 64px; height: 64px; background: linear-gradient(135deg, ${urgentColor}33, ${urgentColor}11); border: 1px solid ${urgentColor}55; border-radius: 20px; display: flex; align-items: center; justify-content: center; margin: 0 auto 1.25rem;">
                <i data-lucide="${urgentIcon}" style="width: 32px; height: 32px; color: ${urgentColor};"></i>
            </div>
            <h2 style="font-size: 1.3rem; font-weight: 800; color: #fff; margin-bottom: 0.5rem;">Aviso de Licença</h2>
            <p style="color: ${urgentColor}; font-weight: 700; font-size: 1rem; margin-bottom: 1rem;">${daysText} para o vencimento!</p>
            <p style="color: #94a3b8; font-size: 0.9rem; line-height: 1.5; margin-bottom: 1.5rem;">
                Sua licença expira em <strong style="color: #fff;">${formatDateBR(expiresAt)}</strong>.
                Recomendamos entrar em contato com antecedência (pelo menos 5 dias) para renovar e evitar interrupções.
            </p>
            <a href="${waLink}" target="_blank" style="display: flex; align-items: center; justify-content: center; gap: 0.5rem; background: #25d366; color: #fff; border-radius: 14px; font-weight: 700; height: 48px; border: none; cursor: pointer; text-decoration: none; font-size: 0.95rem; margin-bottom: 0.75rem; transition: transform 0.2s;" onmouseover="this.style.transform='translateY(-2px)'" onmouseout="this.style.transform='translateY(0)'">
                <i data-lucide="message-square" style="width: 18px; height: 18px;"></i> Renovar pelo WhatsApp
            </a>
            <button id="btn-close-license-warning" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); color: #94a3b8; border-radius: 12px; width: 100%; height: 42px; cursor: pointer; font-size: 0.85rem; transition: all 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.1)'" onmouseout="this.style.background='rgba(255,255,255,0.05)'">
                Fechar e Continuar
            </button>
        </div>
    `;
    document.body.appendChild(overlay);
    lucide.createIcons();

    document.getElementById('btn-close-license-warning').onclick = () => overlay.remove();
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
}

function updateLicenseDashboardCard(user, diffDays) {
    const dateEl = document.getElementById('license-summary-date');
    const statusEl = document.getElementById('license-summary-status');
    const textEl = document.getElementById('license-summary-text');
    const btnOpenMaster = document.getElementById('btn-open-license-master');

    if (dateEl) {
        dateEl.textContent = user && user.expiresAt ? formatDateBR(user.expiresAt) : 'Pendente';
    }
    if (statusEl) {
        if (!user || !user.expiresAt) {
            statusEl.textContent = 'Pendente';
        } else if (diffDays === null) {
            statusEl.textContent = 'Ativa';
        } else if (diffDays < 0) {
            statusEl.textContent = 'Expirada';
        } else if (diffDays <= 5) {
            statusEl.textContent = `Vence em ${diffDays} dia${diffDays !== 1 ? 's' : ''}`;
        } else {
            statusEl.textContent = 'Ativa';
        }
    }
    if (textEl) {
        if (!user || !user.expiresAt) {
            textEl.textContent = isLicenseAdmin(user)
                ? 'Defina a data de expiração para ativar a licença na nuvem.'
                : 'A licença é gerenciada pelo administrador.';
        } else if (diffDays !== null && diffDays < 0) {
            textEl.textContent = 'Licença expirada. Renove agora para restaurar o acesso.';
        } else if (diffDays !== null && diffDays <= 5) {
            textEl.textContent = isLicenseAdmin(user)
                ? 'Vencimento próximo. Renove agora para evitar bloqueio.'
                : 'A licença expira em breve. Contate o administrador.';
        } else {
            textEl.textContent = 'Licença ativa e sincronizada automaticamente com a nuvem.';
        }
    }
    if (btnOpenMaster) {
        btnOpenMaster.style.display = isLicenseAdmin(user) ? 'inline-flex' : 'none';
        btnOpenMaster.onclick = () => {
            if (!isLicenseAdmin(user)) {
                alert('Somente o usuário autorizado pode ajustar a licença.');
                return;
            }
            const modal = document.getElementById('modal-master');
            const loginStage = document.getElementById('master-login');
            const panelStage = document.getElementById('master-panel');
            const superadminStage = document.getElementById('superadmin-panel');
            if (modal) modal.classList.add('active');
            if (loginStage) loginStage.classList.remove('hidden');
            if (panelStage) panelStage.classList.add('hidden');
            if (superadminStage) superadminStage.classList.add('hidden');
        };
    }
}

// ============ CONTRATO E ASSINATURA DIGITAL ============
async function showContractDirectly(email) {
    const screenAuth = document.getElementById('screen-auth');
    const screenMain = document.getElementById('screen-main');
    const screenExpired = document.getElementById('screen-license-expired');
    const screenContract = document.getElementById('screen-contract');
    const contractViewForm = document.getElementById('contract-view-form');
    const contractViewSuccess = document.getElementById('contract-view-success');

    if (screenAuth) {
        screenAuth.classList.remove('active');
        screenAuth.classList.add('hidden');
    }
    if (screenMain) {
        screenMain.classList.remove('active');
        screenMain.classList.add('hidden');
    }
    if (screenExpired) {
        screenExpired.classList.remove('active');
        screenExpired.classList.add('hidden');
    }
    
    let family = null;
    try {
        family = await db.getFamily(email);
        if (!family) {
            if (screenContract) {
                screenContract.classList.remove('hidden');
                screenContract.classList.add('active');
            }
            const termsEl = document.getElementById('contract-terms-text');
            if (termsEl) {
                termsEl.innerHTML = `<p style="color: #f43f5e; font-weight: bold; text-align: center; margin: 2rem 0;">⚠️ ERRO: Licença/Família não encontrada no sistema. Certifique-se de que o link enviado pelo administrador está correto.</p>`;
            }
            const formEl = document.getElementById('contract-sign-form');
            if (formEl) formEl.classList.add('hidden');
            return;
        }

        if (family.contractSigned) {
            if (screenContract) {
                screenContract.classList.remove('hidden');
                screenContract.classList.add('active');
            }
            if (contractViewForm) contractViewForm.classList.add('hidden');
            if (contractViewSuccess) contractViewSuccess.classList.remove('hidden');

            const nameEl = document.getElementById('signed-client-name');
            const cpfEl = document.getElementById('signed-client-cpf');
            if (nameEl) nameEl.textContent = family.contractName;
            if (cpfEl) cpfEl.textContent = family.contractCpf;

            const proceedBtn = document.getElementById('btn-contract-proceed');
            if (proceedBtn) {
                proceedBtn.textContent = 'Ir para Login';
                proceedBtn.onclick = () => {
                    window.location.href = window.location.origin + window.location.pathname;
                };
            }
            return;
        }
    } catch (e) {
        console.error('Erro ao verificar status do contrato da URL:', e);
    }

    if (screenContract) {
        screenContract.classList.remove('hidden');
        screenContract.classList.add('active');
    }

    // Carregar termos do contrato dinamicamente de acordo com o valor cadastrado no banco da família
    const termsEl = document.getElementById('contract-terms-text');
    if (termsEl && family) {
        const val = family.contractValue !== undefined ? Number(family.contractValue) : 19.90;
        const valFormatted = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
        
        termsEl.innerHTML = `
            <p style="margin-top:0; font-weight: 700; color: #fff;">CONTRATO DE LICENÇA DE USO DE SOFTWARE E PRESTAÇÃO DE SERVIÇOS</p>
            <p>Este contrato regula o uso da plataforma de controle financeiro familiar "AL Soluções Web", disponibilizada pelo <strong>CONTRATADO</strong> AL Soluções Web.</p>
            
            <p><strong>1. DO VALOR E PAGAMENTO:</strong><br>
            O licenciamento do sistema possui o valor de <strong>${valFormatted} por mês</strong>. O pagamento deverá ser efetuado de forma mensal, sendo pré-requisito para liberação e manutenção do acesso aos recursos da plataforma.</p>
            
            <p><strong>2. DA SEGURANÇA E BACKUP:</strong><br>
            A plataforma conta com armazenamento em banco de dados seguro na nuvem. Adicionalmente, para a segurança e comodidade do <strong>CONTRATANTE</strong>, o sistema disponibiliza ferramentas de exportação e backup manual nas configurações, permitindo que o usuário baixe e salve uma cópia de segurança local de seus dados sempre que desejar.</p>
            
            <p><strong>3. DO BLOQUEIO E EXCLUSÃO DE DADOS POR INADIMPLÊNCIA:</strong><br>
            O presente licenciamento não possui fidelidade de prazo mínimo. O não pagamento da mensalidade de ${valFormatted} acarretará no <strong>bloqueio imediato do acesso ao sistema por até 15 (quinze) dias</strong> para regularização. Caso a inadimplência persista e complete <strong>15 dias consecutivos de não pagamento, a licença será cancelada definitivamente, ocorrendo a exclusão permanente de todos os dados financeiros inseridos no sistema e a zeragem das informações cadastrais</strong>, sem direito a recuperação e sem qualquer ônus ou multa rescisória para as partes.</p>
            
            <p><strong>4. DA PRIVACIDADE E AUSÊNCIA DE VÍNCULO BANCÁRIO:</strong><br>
            O <strong>CONTRATADO</strong> declara e o <strong>CONTRATANTE</strong> toma ciência de que a plataforma de controle financeiro funciona de forma isolada e manual, <strong>não possuindo qualquer vínculo, integração ou comunicação com contas bancárias, cartões de crédito ou movimentações financeiras reais</strong> do usuário. Ademais, visando à total privacidade, os dados financeiros inseridos são criptografados e isolados por tenant (família), sendo de <strong>exclusiva propriedade e acesso de cada família</strong>. O CONTRATADO não possui acesso aos dados pessoais internos e às movimentações financeiras inseridas pelo CONTRATANTE.</p>

            <p><strong>5. DO ACEITE E ASSINATURA:</strong><br>
            Ao assinar digitalmente este termo, o contratante declara ciência e concordância integral com todas as cláusulas aqui descritas, ciente de que esta assinatura eletrônica possui validade jurídica como prova de contratação.</p>
        `;
    }

    const emailInput = document.getElementById('contract-email');
    if (emailInput) emailInput.value = email;

    setupContractForm(email, { isDirect: true });
}

function setupContractForm(familyId, options = {}) {
    const form = document.getElementById('contract-sign-form');
    if (!form) return;

    // Remover listeners antigos clonando o formulário
    const newForm = form.cloneNode(true);
    form.parentNode.replaceChild(newForm, form);

    const emailInput = newForm.querySelector('#contract-email');
    if (emailInput) emailInput.value = familyId;

    const btnLogout = newForm.querySelector('#btn-contract-logout');
    if (btnLogout) {
        if (options.isDirect) {
            btnLogout.classList.add('hidden');
        } else {
            btnLogout.classList.remove('hidden');
            btnLogout.onclick = () => {
                db.logout();
                location.reload();
            };
        }
    }

    newForm.onsubmit = async (e) => {
        e.preventDefault();
        const errEl = newForm.querySelector('#contract-error');
        if (errEl) errEl.classList.add('hidden');

        const nameInput = newForm.querySelector('#contract-fullname');
        const cpfInput = newForm.querySelector('#contract-cpf');
        const agreeCheck = newForm.querySelector('#contract-agree');

        const name = nameInput ? nameInput.value.trim() : '';
        const cpf = cpfInput ? cpfInput.value.trim() : '';
        const agreed = agreeCheck ? agreeCheck.checked : false;

        if (window.addDebugLog) window.addDebugLog(`onsubmit disparado. Nome: "${name}", CPF: "${cpf}", Licença: "${familyId}"`);

        if (!name) {
            if (errEl) { errEl.textContent = 'Por favor, informe o seu Nome Completo.'; errEl.classList.remove('hidden'); }
            return;
        }
        if (!cpf) {
            if (errEl) { errEl.textContent = 'Por favor, informe o seu CPF.'; errEl.classList.remove('hidden'); }
            return;
        }
        if (!agreed) {
            if (errEl) { errEl.textContent = 'Você precisa marcar o checkbox de concordância com os termos.'; errEl.classList.remove('hidden'); }
            return;
        }
        if (!familyId) {
            if (errEl) { errEl.textContent = 'Erro: e-mail da licença não identificado. Verifique o link e tente novamente.'; errEl.classList.remove('hidden'); }
            return;
        }

        const submitBtn = newForm.querySelector('button[type="submit"]');
        const originalHtml = submitBtn ? submitBtn.innerHTML : '';
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '⏳ Registrando Assinatura...';
        }

        try {
            if (window.addDebugLog) window.addDebugLog('Chamando db.signContract...');
            const res = await db.signContract(familyId, name, cpf, 'via-link-direto', '');

            if (res && res.ok) {
                if (window.addDebugLog) window.addDebugLog('db.signContract retornou OK: true');
                const contractViewForm = document.getElementById('contract-view-form');
                const contractViewSuccess = document.getElementById('contract-view-success');
                if (contractViewForm) contractViewForm.classList.add('hidden');
                if (contractViewSuccess) contractViewSuccess.classList.remove('hidden');

                const nameEl = document.getElementById('signed-client-name');
                const cpfEl = document.getElementById('signed-client-cpf');
                if (nameEl) nameEl.textContent = name;
                if (cpfEl) cpfEl.textContent = cpf;

                const proceedBtn = document.getElementById('btn-contract-proceed');
                if (proceedBtn) {
                    proceedBtn.textContent = 'Ir para Login';
                    proceedBtn.onclick = () => {
                        window.location.href = window.location.origin + window.location.pathname;
                    };
                }
            } else {
                const msg = (res && res.msg) ? res.msg : 'Falha ao salvar. Verifique sua conexão e tente novamente.';
                if (window.addDebugLog) window.addDebugLog(`db.signContract retornou falha: "${msg}"`);
                if (errEl) { errEl.textContent = msg; errEl.classList.remove('hidden'); }
                if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = originalHtml; }
            }
        } catch (err) {
            const errorText = err ? (err.message || String(err)) : 'Erro desconhecido';
            if (window.addDebugLog) window.addDebugLog(`Exceção capturada em onsubmit: "${errorText}"`);
            if (errEl) {
                errEl.textContent = 'Erro de conexão: ' + errorText;
                errEl.classList.remove('hidden');
            }
            if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = originalHtml || 'Assinar Contrato Digitalmente'; }
        }
    };
}

function printSignedContract(family) {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        alert('Por favor, permita pop-ups para imprimir o contrato.');
        return;
    }
    const signedDate = new Date(family.contractSignedAt).toLocaleString('pt-BR');
    const contractVal = family.contractValue !== undefined ? Number(family.contractValue) : 19.90;
    const contractValFormatted = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(contractVal);
    
    const defaultContractText = `
        <p>Este contrato regula o uso da plataforma de controle financeiro familiar "AL Soluções Web", disponibilizada pelo <strong>CONTRATADO</strong> AL Soluções Web.</p>
        
        <p><strong>1. DO VALOR E PAGAMENTO:</strong><br>
        O licenciamento do sistema possui o valor de <strong>${contractValFormatted} por mês</strong>. O pagamento deverá ser efetuado de forma mensal, sendo pré-requisito para liberação e manutenção do acesso aos recursos da plataforma.</p>
        
        <p><strong>2. DA SEGURANÇA E BACKUP:</strong><br>
        A plataforma conta com armazenamento em banco de dados seguro na nuvem. Adicionalmente, para a segurança e comodidade do <strong>CONTRATANTE</strong>, o sistema disponibiliza ferramentas de exportação e backup manual nas configurações, permitindo que o usuário baixe e salve uma cópia de segurança local de seus dados sempre que desejar.</p>
        
        <p><strong>3. DO BLOQUEIO E EXCLUSÃO DE DADOS POR INADIMPLÊNCIA:</strong><br>
        O presente licenciamento não possui fidelidade de prazo mínimo. O não pagamento da mensalidade de ${contractValFormatted} acarretará no <strong>bloqueio imediato do acesso ao sistema por até 15 (quinze) dias</strong> para regularização. Caso a inadimplência persista e complete <strong>15 dias consecutivos de não pagamento, a licença será cancelada definitivamente, ocorrendo a exclusão permanente de todos os dados financeiros inseridos no sistema e a zeragem das informações cadastrais</strong>, sem direito a recuperação e sem qualquer ônus ou multa rescisória para as partes.</p>
        
        <p><strong>4. DA PRIVACIDADE E AUSÊNCIA DE VÍNCULO BANCÁRIO:</strong><br>
        O <strong>CONTRATADO</strong> declara e o <strong>CONTRATANTE</strong> toma ciência de que a plataforma de controle financeiro funciona de forma isolada e manual, <strong>não possuindo qualquer vínculo, integração ou comunicação com contas bancárias, cartões de crédito ou movimentações financeiras reais</strong> do contratante. Ademais, visando à total privacidade, os dados financeiros inseridos são criptografados e isolados por tenant (família), sendo de <strong>exclusiva propriedade e acesso de cada família</strong>. O CONTRATADO não possui acesso aos dados pessoais internos e às movimentações financeiras inseridas pelo CONTRATANTE.</p>

        <p><strong>5. DO ACEITE E ASSINATURA:</strong><br>
        Ao assinar digitalmente este termo, o contratante declara ciência e concordância integral com todas as cláusulas aqui descritas, ciente de que esta assinatura eletrônica possui validade jurídica como prova de contratação.</p>
    `;

    const content = `
    <!DOCTYPE html>
    <html>
    <head>
        <title>Contrato Assinado - ${family.name || family.familyName || 'Cliente'}</title>
        <meta charset="utf-8">
        <style>
            body {
                font-family: Arial, sans-serif;
                color: #333;
                line-height: 1.6;
                padding: 1.5cm;
                max-width: 800px;
                margin: 0 auto;
            }
            .header {
                text-align: center;
                border-bottom: 2px solid #333;
                padding-bottom: 10px;
                margin-bottom: 20px;
            }
            .header h1 {
                font-size: 20px;
                margin: 0;
            }
            .header p {
                font-size: 12px;
                color: #666;
                margin: 5px 0 0;
            }
            .contract-text {
                font-size: 12px;
                text-align: justify;
            }
            .signature-box {
                margin-top: 30px;
                padding: 15px;
                border: 1px solid #ccc;
                background-color: #f9f9f9;
                font-size: 12px;
            }
            .signature-box h3 {
                margin-top: 0;
                color: #2e7d32;
                border-bottom: 1px solid #ddd;
                padding-bottom: 5px;
            }
            .signature-box p {
                margin: 5px 0;
            }
            .footer {
                margin-top: 40px;
                font-size: 9px;
                color: #888;
                text-align: center;
                border-top: 1px solid #ddd;
                padding-top: 10px;
            }
            @media print {
                body {
                    padding: 0;
                }
                .no-print {
                    display: none;
                }
            }
        </style>
    </head>
    <body>
        <div class="no-print" style="margin-bottom: 20px; text-align: right;">
            <button onclick="window.print()" style="padding: 8px 16px; background-color: #007bff; color: #fff; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">Imprimir / Salvar em PDF</button>
        </div>
        <div class="header">
            <h1>CONTRATO DE LICENÇA DE USO DE SOFTWARE</h1>
            <p>Assinado Eletronicamente via Plataforma AL Soluções Web</p>
        </div>
        <div class="contract-text">
            ${family.contractText || defaultContractText}
        </div>
        <div class="signature-box">
            <h3>🔒 ASSINATURA ELETRÔNICA</h3>
            <p><strong>Nome do Signatário:</strong> ${family.contractName}</p>
            <p><strong>CPF:</strong> ${family.contractCpf}</p>
            <p><strong>E-mail de Cadastro:</strong> ${family.adminEmail || family.familyId}</p>
            <p><strong>Data e Hora da Assinatura:</strong> ${signedDate}</p>
            <p><strong>Endereço IP de Origem:</strong> ${family.contractIp}</p>
            <p><strong>Mensalidade:</strong> ${contractValFormatted} / mês</p>
            <p><strong>Status do Contrato:</strong> Ativo (Sujeito a bloqueio imediato após vencimento e cancelamento definitivo com exclusão permanente de dados após 15 dias de inadimplência)</p>
            <br>
            <p style="font-size: 10px; color: #666; font-style: italic;">
                Assinatura eletrônica realizada em conformidade com a Medida Provisória nº 2.200-2/2001 e a Lei nº 14.063/2020.
            </p>
        </div>
        <div class="footer">
            <p>Este documento é uma via impressa do contrato assinado eletronicamente armazenado nos servidores da plataforma.</p>
        </div>
    </body>
    </html>
    `;
    printWindow.document.write(content);
    printWindow.document.close();
}

// ============ AUTH ============
function switchTab(showFormId, hideFormId, activeTabId, inactiveTabId) {
    const showForm = document.getElementById(showFormId);
    const hideForm = document.getElementById(hideFormId);
    const activeTab = document.getElementById(activeTabId);
    const inactiveTab = document.getElementById(inactiveTabId);

    if (!showForm || !hideForm || !activeTab || !inactiveTab) return;

    activeTab.classList.add('active');
    inactiveTab.classList.remove('active');

    // Smooth transition
    hideForm.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    hideForm.style.opacity = '0';
    hideForm.style.transform = 'translateY(-10px)';

    setTimeout(() => {
        hideForm.classList.add('hidden');
        showForm.classList.remove('hidden');

        showForm.style.opacity = '0';
        showForm.style.transform = 'translateY(10px)';
        showForm.style.transition = 'opacity 0.3s ease, transform 0.3s ease';

        // Force reflow
        showForm.offsetHeight;

        showForm.style.opacity = '1';
        showForm.style.transform = 'translateY(0)';
    }, 200);
}

function setupAuthForms() {
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const btnTabLogin = document.getElementById('btn-tab-login');
    const btnTabRegister = document.getElementById('btn-tab-register');

    if (btnTabLogin && btnTabRegister) {
        btnTabLogin.onclick = () => switchTab('login-form', 'register-form', 'btn-tab-login', 'btn-tab-register');
        btnTabRegister.onclick = () => switchTab('register-form', 'login-form', 'btn-tab-register', 'btn-tab-login');
    }

    if (loginForm) {
        loginForm.onsubmit = async (e) => {
            e.preventDefault();
            const submitBtn = loginForm.querySelector('.submit-btn');
            const originalHtml = submitBtn.innerHTML;
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i data-lucide="loader" class="spin"></i> Entrando...';
            lucide.createIcons();

            const email = document.getElementById('login-email').value;
            const password = document.getElementById('login-password').value;
            const result = await db.loginFamily(email, password);
            
            if (result.ok) {
                updateAppFlow();
            } else {
                showError('login-error', result.msg);
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalHtml;
                lucide.createIcons();
            }
        };
    }

    if (registerForm) {
        registerForm.onsubmit = async (e) => {
            e.preventDefault();
            const submitBtn = registerForm.querySelector('.submit-btn');
            const originalHtml = submitBtn.innerHTML;
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i data-lucide="loader" class="spin"></i> Criando Acesso...';
            lucide.createIcons();

            const name = document.getElementById('register-member-name').value;
            const email = document.getElementById('register-member-email').value;
            const password = document.getElementById('register-member-password').value;

            const result = await db.registerMember(name, email, password);
            
            if (result.ok) {
                updateAppFlow();
            } else {
                showError('register-error', result.msg);
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalHtml;
                lucide.createIcons();
            }
        };
    }
}

function showError(id, msg) {
    const el = document.getElementById(id);
    el.textContent = msg;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 4000);
}

// ============ MAIN APP ============
async function initializeApp() {
    renderUser();
    setupNavigation();
    setupTransactionForm();
    setupMasterPanel();
    setupAIChat();
    setupGuideModal();
    setupDashboardFilter();
    setupInsightsFilter();
    setupInsightsTabs();
    setupSyncBtn();
    setupImportBtn();
    setupCardFilter();
    setupContasView();
    setupPDFReport();
    setupChangePasswordModal();
    setupBankAccountsAndCardsManagement();
    // Header logout
    document.getElementById('header-logout-btn').onclick = () => {
        if (confirm('Deseja sair da conta?')) { db.logout(); location.reload(); }
    };
    // Bottom nav logout button
    const navLogoutBtn = document.getElementById('nav-logout-btn');
    if (navLogoutBtn) {
        navLogoutBtn.onclick = () => {
            if (confirm('Deseja sair da conta?')) { db.logout(); location.reload(); }
        };
    }
    await renderDashboard();
    await populateCardsAndAccountsOptions();
    setupRealtimeSubscription();
    startPeriodicSync();
}

let _realtimeSubscription = null;
function setupRealtimeSubscription() {
    if (_realtimeSubscription) return;

    const session = db.getSession();
    if (!session || !session.familyId) return;

    _realtimeSubscription = supabase
        .channel('realtime-db-sync')
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'transactions' },
            async (payload) => {
                console.log('Realtime change in transactions detected:', payload);
                await refreshActiveViews();
            }
        )
        .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'master_config' },
            async (payload) => {
                console.log('Realtime change in master_config detected:', payload);
                await refreshActiveViews();
            }
        )
        .subscribe();
}

async function refreshActiveViews() {
    db.invalidateCache();
    const activeView = document.querySelector('.view.active');
    if (!activeView) return;
    await _renderActiveView(activeView.id);
}

async function _renderActiveView(viewId) {
    if (viewId === 'view-dashboard') {
        await renderDashboard();
    } else if (viewId === 'view-insights') {
        await renderInsights();
    } else if (viewId === 'view-cartao') {
        await renderCardView(false);
    } else if (viewId === 'view-contas') {
        await renderContasView();
    } else if (viewId === 'view-metas') {
        await renderDashboard(); // metas/sonhos são renderizados como parte do dashboard
    }
}

let _periodicSyncInterval = null;
function startPeriodicSync() {
    if (_periodicSyncInterval) return;
    
    // ─── Sincroniza quando o usuário volta para o app (celular) ───────────
    document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible') {
            console.log('[Sync] App voltou ao foco — forçando atualização...');
            try {
                const session = db.getSession();
                if (!session || !session.familyId) return;
                await Promise.all([
                    db.getTransactions(true),
                    db.getMaster(true)
                ]);
                const activeView = document.querySelector('.view.active');
                if (activeView) await _renderActiveView(activeView.id);
            } catch (err) {
                console.warn('[Sync] Erro ao sincronizar ao voltar ao foco:', err);
            }
        }
    });

    // ─── Polling periódico como fallback ──────────────────────────────────
    _periodicSyncInterval = setInterval(async () => {
        try {
            const session = db.getSession();
            if (!session || !session.familyId) return;
            
            // Se a aba está oculta (celular em background), não renderiza UI
            if (document.visibilityState !== 'visible') return;

            // Force fetch fresh data in background to update local cache
            await Promise.all([
                db.getTransactions(true),
                db.getMaster(true)
            ]);
            
            // Re-render current active view with the new data
            const activeView = document.querySelector('.view.active');
            if (activeView) await _renderActiveView(activeView.id);
        } catch (err) {
            console.warn('Erro na sincronização periódica de segundo plano:', err);
        }
    }, 5000); // Polling a cada 5 segundos
}

function populateYearOptions(selectElement) {
    if (!selectElement) return;
    selectElement.innerHTML = '';
    for (let y = 2023; y <= 2050; y++) {
        const opt = document.createElement('option');
        opt.value = y;
        opt.textContent = y;
        selectElement.appendChild(opt);
    }
}

function setupDashboardFilter() {
    const selM = document.getElementById('dash-month-select');
    const selY = document.getElementById('dash-year-select');
    const selB = document.getElementById('dash-bank-select');
    if (!selM || !selY) return;
    populateYearOptions(selY);
    selM.value = dashMonth;
    selY.value = dashYear;
    const selD = document.getElementById('dash-day-select');
    populateDayOptions(selD, dashMonth, dashYear, dashDay);
    atualizarDestaquePeriodo('dash-period-text', dashMonth, dashYear, dashDay);
    selM.onchange = async (e) => {
        dashMonth = parseInt(e.target.value);
        populateDayOptions(selD, dashMonth, dashYear, dashDay);
        atualizarDestaquePeriodo('dash-period-text', dashMonth, dashYear, dashDay);
        await renderDashboard();
    };
    selY.onchange = async (e) => {
        dashYear = parseInt(e.target.value);
        populateDayOptions(selD, dashMonth, dashYear, dashDay);
        atualizarDestaquePeriodo('dash-period-text', dashMonth, dashYear, dashDay);
        await renderDashboard();
    };
    if (selD) {
        selD.onchange = async (e) => {
            dashDay = e.target.value;
            atualizarDestaquePeriodo('dash-period-text', dashMonth, dashYear, dashDay);
            await renderDashboard();
        };
    }
    if (selB) {
        selB.value = dashSelectedBank;
        selB.onchange = async (e) => {
            dashSelectedBank = e.target.value;
            await renderDashboard();
        };
    }
}

function setupInsightsFilter() {
    const selM = document.getElementById('month-select');
    const selY = document.getElementById('year-select');
    if (!selM || !selY) return;
    populateYearOptions(selY);
    selM.value = insightsMonth;
    selY.value = insightsYear;
    selM.onchange = async (e) => { insightsMonth = parseInt(e.target.value); await renderInsights(); };
    selY.onchange = async (e) => { insightsYear = parseInt(e.target.value); await renderInsights(); };
}

function setupPDFReport() {
    const btn = document.getElementById('btn-pdf-report');
    if (!btn) return;
    btn.onclick = () => _showPDFDatePickerModal();
}

function _showPDFDatePickerModal() {
    // Remove modal anterior se existir
    const existingModal = document.getElementById('pdf-date-picker-modal');
    if (existingModal) existingModal.remove();

    // Formata data como YYYY-MM-DD respeitando o fuso local (sem conversão UTC)
    const toInput = (d) => {
        const y   = d.getFullYear();
        const m   = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    };

    // Calcula padrão: primeiro e último dia do mês de insights atual
    const now = new Date();
    const defaultYear  = insightsYear  || now.getFullYear();
    const defaultMonth = (insightsMonth !== undefined && insightsMonth !== null) ? insightsMonth : now.getMonth();
    const firstDay = new Date(defaultYear, defaultMonth, 1);
    const lastDay  = new Date(defaultYear, defaultMonth + 1, 0);

    const overlay = document.createElement('div');
    overlay.id = 'pdf-date-picker-modal';
    overlay.style.cssText = `
        position: fixed; inset: 0; z-index: 99998;
        background: rgba(0,0,0,0.55); backdrop-filter: blur(4px);
        display: flex; align-items: center; justify-content: center;
        padding: 16px;
    `;
    overlay.innerHTML = `
        <div style="
            background: #fff; border-radius: 20px; padding: 32px 28px;
            width: 100%; max-width: 420px; box-shadow: 0 25px 60px rgba(0,0,0,0.25);
            font-family: 'Outfit', 'Inter', sans-serif;
        ">
            <div style="display:flex; align-items:center; gap:10px; margin-bottom:24px;">
                <span style="font-size:28px;">📄</span>
                <div>
                    <h2 style="margin:0; font-size:1.2rem; font-weight:800; color:#0f172a;">Gerar Relatório PDF</h2>
                    <p style="margin:4px 0 0; font-size:0.82rem; color:#64748b;">Selecione o período do relatório</p>
                </div>
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-bottom:20px;">
                <div>
                    <label style="display:block; font-size:0.78rem; font-weight:700; color:#475569; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">Data Inicial</label>
                    <input id="pdf-date-start" type="date" style="
                        width:100%; box-sizing:border-box; border:2px solid #e2e8f0;
                        border-radius:10px; padding:10px 12px; font-size:0.9rem;
                        color:#0f172a; outline:none; font-family:inherit;
                    ">
                </div>
                <div>
                    <label style="display:block; font-size:0.78rem; font-weight:700; color:#475569; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px;">Data Final</label>
                    <input id="pdf-date-end" type="date" style="
                        width:100%; box-sizing:border-box; border:2px solid #e2e8f0;
                        border-radius:10px; padding:10px 12px; font-size:0.9rem;
                        color:#0f172a; outline:none; font-family:inherit;
                    ">
                </div>
            </div>

            <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:24px;">
                <button id="pdf-preset-month" style="font-size:0.78rem; padding:6px 12px; border:1px solid #e2e8f0; border-radius:8px; background:#f8fafc; color:#475569; cursor:pointer; font-weight:600; font-family:inherit;">Mês Atual</button>
                <button id="pdf-preset-lastmonth" style="font-size:0.78rem; padding:6px 12px; border:1px solid #e2e8f0; border-radius:8px; background:#f8fafc; color:#475569; cursor:pointer; font-weight:600; font-family:inherit;">Mês Anterior</button>
                <button id="pdf-preset-quarter" style="font-size:0.78rem; padding:6px 12px; border:1px solid #e2e8f0; border-radius:8px; background:#f8fafc; color:#475569; cursor:pointer; font-weight:600; font-family:inherit;">Último Trimestre</button>
                <button id="pdf-preset-year" style="font-size:0.78rem; padding:6px 12px; border:1px solid #e2e8f0; border-radius:8px; background:#f8fafc; color:#475569; cursor:pointer; font-weight:600; font-family:inherit;">Ano Atual</button>
            </div>

            <div style="display:flex; gap:10px;">
                <button id="pdf-date-cancel" style="
                    flex:1; padding:12px; border:1px solid #e2e8f0; border-radius:12px;
                    background:#f8fafc; color:#475569; font-weight:700; font-size:0.9rem;
                    cursor:pointer; font-family:inherit;
                ">Cancelar</button>
                <button id="pdf-date-confirm" style="
                    flex:2; padding:12px; border:none; border-radius:12px;
                    background:linear-gradient(135deg,#4f46e5,#7c3aed); color:#fff;
                    font-weight:700; font-size:0.9rem; cursor:pointer; font-family:inherit;
                    box-shadow:0 4px 15px rgba(79,70,229,0.35);
                ">🖨️ Gerar Relatório PDF</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    // Define valores DEPOIS de inserir no DOM — garante funcionamento em todos os browsers
    const inputStart = overlay.querySelector('#pdf-date-start');
    const inputEnd   = overlay.querySelector('#pdf-date-end');
    inputStart.value = toInput(firstDay);
    inputEnd.value   = toInput(lastDay);

    // Fechar ao clicar fora
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    // Botão cancelar
    overlay.querySelector('#pdf-date-cancel').onclick = () => overlay.remove();

    // Atalhos de período
    const setRange = (start, end) => {
        overlay.querySelector('#pdf-date-start').value = toInput(start);
        overlay.querySelector('#pdf-date-end').value   = toInput(end);
    };
    overlay.querySelector('#pdf-preset-month').onclick = () => {
        const d = new Date(); setRange(new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth()+1, 0));
    };
    overlay.querySelector('#pdf-preset-lastmonth').onclick = () => {
        const d = new Date(); setRange(new Date(d.getFullYear(), d.getMonth()-1, 1), new Date(d.getFullYear(), d.getMonth(), 0));
    };
    overlay.querySelector('#pdf-preset-quarter').onclick = () => {
        const d = new Date(); setRange(new Date(d.getFullYear(), d.getMonth()-2, 1), new Date(d.getFullYear(), d.getMonth()+1, 0));
    };
    overlay.querySelector('#pdf-preset-year').onclick = () => {
        const d = new Date(); setRange(new Date(d.getFullYear(), 0, 1), new Date(d.getFullYear(), 11, 31));
    };

    // Confirmar geração
    const confirmBtn = overlay.querySelector('#pdf-date-confirm');
    confirmBtn.onclick = async () => {
        const startVal = overlay.querySelector('#pdf-date-start').value;
        const endVal   = overlay.querySelector('#pdf-date-end').value;
        if (!startVal || !endVal) { alert('Por favor, selecione a data inicial e final.'); return; }
        if (startVal > endVal) { alert('A data inicial deve ser anterior à data final.'); return; }
        overlay.remove();
        const originalHtml = confirmBtn.innerHTML;
        try {
            await generatePDFReport(startVal, endVal);
        } catch (e) {
            console.error('Erro ao gerar PDF:', e);
            alert('Erro ao gerar relatório: ' + e.message);
        }
    };
}

async function generatePDFReport(startDateStr, endDateStr) {
    const [allTxs, familyMembers, user, masterConfig] = await Promise.all([
        db.getTransactions(),
        db.getFamilyMembers(),
        db.getCurrentUser(),
        db.getMaster()
    ]);
    const familyName = user ? user.familyName : 'Minha Família';

    // Suporte a chamadas legadas com (month, year) — detecta pelo tipo dos parâmetros
    let startDate, endDate, periodLabel;
    if (typeof startDateStr === 'number' || (typeof startDateStr === 'string' && !startDateStr.includes('-'))) {
        // Chamada legada: generatePDFReport(month, year)
        const month = Number(startDateStr);
        const year  = Number(endDateStr);
        startDate = new Date(year, month, 1);
        endDate   = new Date(year, month + 1, 0);
        const monthNames = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
        periodLabel = `${monthNames[month]} / ${year}`;
    } else {
        startDate = new Date(startDateStr + 'T00:00:00');
        endDate   = new Date(endDateStr   + 'T23:59:59');
        const fmt = (d) => d.toLocaleDateString('pt-BR');
        periodLabel = `${fmt(startDate)} a ${fmt(endDate)}`;
    }

    // Filter txs for the selected period (exclude deleted)
    const txs = allTxs.filter(t => {
        if (t.deleted) return false;
        const d = new Date(t.date + (t.date.includes('T') ? '' : 'T12:00:00'));
        return d >= startDate && d <= endDate;
    });

    const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
    const isCard = (t) => isCardTransaction(t, cardNames);


    const isVale = (t) => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));

    // Entradas: type === 'income' e não é pagamento de fatura
    const incomes = txs.filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura');
    const totalIncomes = incomes.reduce((s, t) => s + t.amount, 0);

    // Saídas (Pago): despesas em dinheiro/débito que não são cartão e NÃO são Pagamento de Fatura
    const paidExpenses = txs.filter(t => 
        t.type === 'expense' && !isCard(t) && t.category !== 'Pagamento de Fatura'
    );
    const totalPaid = paidExpenses.reduce((s, t) => s + t.amount, 0);

    // Compras no Cartão (A pagar): despesas no cartão que não são pagamento de fatura
    const cardExpenses = txs.filter(t => t.type === 'expense' && isCard(t) && t.category !== 'Pagamento de Fatura');
    const totalCardRaw = cardExpenses.reduce((s, t) => s + t.amount, 0);

    // No período selecionado, o total de compras no cartão é o total bruto das despesas no cartão
    const totalCard = totalCardRaw;

    // Total geral de despesas = dinheiro/débito + cartão
    const totalAllExpenses = totalPaid + totalCard;

    // Saldo Líquido do período = Receitas - Total Geral de Despesas
    const netBalance = totalIncomes - totalAllExpenses;

    // Helper formatting
    const formatDateBRLocal = (dateStr) => {
        if (!dateStr) return 'N/A';
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        return d.toLocaleDateString('pt-BR');
    };

    const formatCurrencyLocal = (val) => {
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val);
    };

    // Sort transactions by date (oldest first for reports)
    const sortTxs = (arr) => [...arr].sort((a, b) => new Date(a.date) - new Date(b.date));

    const sortedIncomes = sortTxs(incomes);
    const sortedPaid = sortTxs(paidExpenses);
    const sortedCard = sortTxs(cardExpenses);

    const renderTableRows = (arr, isSaida = false) => {
        if (arr.length === 0) {
            return `<tr><td colspan="5" class="text-center" style="color: #64748b; font-style: italic;">Nenhum lançamento registrado.</td></tr>`;
        }
        return arr.map(t => {
            let cleanDesc = t.description || '';
            cleanDesc = cleanDesc.replace(/\s*\[imp:[^\]]+\]/gi, '').replace(' [VA]', '');
            
            let badge = '';
            if (isVale(t)) {
                badge = `<span class="badge" style="background:#fef3c7;color:#d97706;">VALE</span>`;
            } else if (isCard(t)) {
                badge = `<span class="badge badge-card">CARTÃO</span>`;
            } else if (t.category === 'Pagamento de Fatura') {
                badge = `<span class="badge" style="background:#eff6ff;color:#1d4ed8;">FATURA</span>`;
            } else {
                badge = `<span class="badge" style="background:#f1f5f9;color:#475569;">DINHEIRO</span>`;
            }

            const member = (familyMembers || []).find(m => m.email.toLowerCase() === (t.user_id || '').toLowerCase());
            const launcherName = member ? member.name : (t.user_id && t.user_id !== 'unknown' ? t.user_id.split('@')[0] : 'Sistema');

            // Format description to show account name if exists
            const accMatch = cleanDesc.match(/\[conta:\s*([^\]]+)\]/i);
            let accountInfo = '';
            if (accMatch) {
                accountInfo = ` <small style="color: #64748b; font-weight: normal;">(${accMatch[1]})</small>`;
                cleanDesc = cleanDesc.replace(/\s*\[conta:[^\]]+\]/gi, '');
            }

            return `
            <tr>
                <td>${formatDateBRLocal(t.date)}</td>
                <td><strong>${cleanDesc}</strong>${accountInfo}</td>
                <td>${t.category}</td>
                <td>${launcherName} ${badge}</td>
                <td class="text-right" style="font-weight: 600; color: ${isSaida ? '#b91c1c' : '#15803d'};">
                    ${isSaida ? '-' : '+'} ${formatCurrencyLocal(t.amount)}
                </td>
            </tr>
            `;
        }).join('');
    };

    // Build HTML — iOS-safe approach (no window.open('', '_blank') which is blocked by Safari)
    const htmlContent = `<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Relatório Financeiro - ${periodLabel}</title>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap');
        body { font-family: 'Outfit', 'Inter', sans-serif; color: #1e293b; padding: 30px; background: #ffffff; margin: 0; }
        .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 20px; margin-bottom: 30px; }
        .header-title h1 { margin: 0; font-size: 24px; font-weight: 800; color: #0f172a; }
        .header-title p { margin: 5px 0 0 0; color: #64748b; font-size: 14px; font-weight: 500; }
        .header-meta { text-align: right; font-size: 12px; color: #64748b; }
        .summary-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin-bottom: 30px; }
        .summary-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 15px; }
        .summary-card label { display: block; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 5px; }
        .summary-card span { display: block; font-size: 18px; font-weight: 800; color: #0f172a; }
        .summary-card.inflow span { color: #16a34a; }
        .summary-card.outflow span { color: #dc2626; }
        .summary-card.balance span.positive { color: #16a34a; }
        .summary-card.balance span.negative { color: #dc2626; }
        h2.section-title { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 35px; margin-bottom: 12px; text-transform: uppercase; letter-spacing: 0.5px; }
        table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 25px; }
        th { background: #f1f5f9; color: #475569; font-weight: 700; padding: 10px 12px; text-align: left; border-bottom: 2px solid #cbd5e1; }
        td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; color: #334155; }
        tr:hover td { background: #f8fafc; }
        .text-right { text-align: right; }
        .text-center { text-align: center; }
        .badge { font-size: 9px; font-weight: 700; padding: 2px 6px; border-radius: 4px; display: inline-block; margin-left: 5px; }
        .badge-card { background: #e0e7ff; color: #3730a3; }
        .action-bar { display: flex; justify-content: center; margin-bottom: 30px; gap: 10px; flex-wrap: wrap; }
        .btn-action { background: #0f172a; color: white; border: none; padding: 10px 20px; font-weight: 600; font-size: 14px; border-radius: 8px; cursor: pointer; }
        .btn-action.secondary { background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; }
        .footer { margin-top: 50px; border-top: 1px solid #e2e8f0; padding-top: 20px; text-align: center; font-size: 11px; color: #94a3b8; }
        @media print { .action-bar { display: none !important; } body { padding: 0; } }
        @media (max-width: 600px) { .summary-grid { grid-template-columns: 1fr 1fr; } .header { flex-direction: column; gap: 10px; } }
    </style>
</head>
<body>
    <div class="action-bar">
        <button class="btn-action" onclick="window.print()">🖨️ Imprimir / Salvar PDF</button>
        <button class="btn-action secondary" onclick="window.close()">Fechar Janela</button>
    </div>
    <div class="header">
        <div class="header-title">
            <h1>Relatório Financeiro</h1>
            <p>Família: <strong>${familyName}</strong> • Período: <strong>${periodLabel}</strong></p>
        </div>
        <div class="header-meta">
            <p>Gerado em: ${new Date().toLocaleDateString('pt-BR')} às ${new Date().toLocaleTimeString('pt-BR')}</p>
            <p style="font-weight: bold; color: #4338ca;">AL Soluções Web - Versão 4.0 Pro</p>
        </div>
    </div>
    <div class="summary-grid">
        <div class="summary-card inflow"><label>Receitas (Entradas)</label><span>${formatCurrencyLocal(totalIncomes)}</span></div>
        <div class="summary-card outflow"><label>Despesas Pagas (Dinheiro/Débito)</label><span>${formatCurrencyLocal(totalPaid)}</span></div>
        <div class="summary-card"><label>Compras no Cartão (A Pagar)</label><span style="color: #4f46e5;">${formatCurrencyLocal(totalCard)}</span></div>
        <div class="summary-card outflow" style="border:2px solid #dc2626;"><label>Total de Despesas ★</label><span>${formatCurrencyLocal(totalAllExpenses)}</span></div>
        <div class="summary-card balance"><label>Saldo Líquido</label><span class="${netBalance >= 0 ? 'positive' : 'negative'}">${formatCurrencyLocal(netBalance)}</span></div>
    </div>
    <p style="font-size:11px; color:#64748b; margin:-20px 0 25px; text-align:right;">★ Total de Despesas = Despesas Pagas + Cartão (equivalente ao valor exibido na tela)</p>
    <h2 class="section-title">🟢 Receitas (Tudo que entrou)</h2>
    <table><thead><tr><th style="width:12%">Data</th><th style="width:38%">Descrição</th><th style="width:20%">Categoria</th><th style="width:15%">Membro / Tipo</th><th style="width:15%" class="text-right">Valor</th></tr></thead><tbody>${renderTableRows(sortedIncomes, false)}</tbody></table>
    <h2 class="section-title">🔴 Despesas Pagas (Tudo que foi pago)</h2>
    <table><thead><tr><th style="width:12%">Data</th><th style="width:38%">Descrição</th><th style="width:20%">Categoria</th><th style="width:15%">Membro / Tipo</th><th style="width:15%" class="text-right">Valor</th></tr></thead><tbody>${renderTableRows(sortedPaid, true)}</tbody></table>
    <h2 class="section-title">💳 Compras no Cartão (A pagar na fatura)</h2>
    <table><thead><tr><th style="width:12%">Data</th><th style="width:38%">Descrição</th><th style="width:20%">Categoria</th><th style="width:15%">Membro / Tipo</th><th style="width:15%" class="text-right">Valor</th></tr></thead><tbody>${renderTableRows(sortedCard, true)}</tbody></table>
    <div class="footer"><p>Este documento é um relatório oficial emitido pelo AL Soluções Web • Controle Financeiro Familiar</p></div>
</body>
</html>`;

    // ── Exibição universal: modal full-screen dentro do próprio app ──────────
    // Funciona em iOS Safari, Android, Desktop — sem depender de window.open() ou Blob URL
    _showReportModal(htmlContent, periodLabel);
}

function _showReportModal(htmlContent, periodLabel) {
    // Remove modal anterior se existir
    const existing = document.getElementById('pdf-report-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'pdf-report-modal';
    overlay.style.cssText = `
        position: fixed; inset: 0; z-index: 99999;
        background: #fff;
        display: flex; flex-direction: column;
        overflow: hidden;
    `;

    // Barra de ações no topo
    overlay.innerHTML = `
        <div id="pdf-action-bar" style="
            display: flex; align-items: center; justify-content: space-between;
            gap: 10px; padding: 10px 16px;
            background: linear-gradient(135deg, #0f172a, #1e293b);
            border-bottom: 1px solid rgba(255,255,255,0.1);
            flex-shrink: 0;
        ">
            <span style="color:#fff; font-weight:700; font-size:0.95rem;">
                📄 Relatório — ${periodLabel}
            </span>
            <div style="display:flex; gap:8px; align-items:center;">
                <button id="pdf-btn-print" style="
                    background: #4f46e5; color: #fff; border: none;
                    border-radius: 10px; padding: 8px 16px;
                    font-weight: 700; font-size: 0.85rem; cursor: pointer;
                    display: flex; align-items: center; gap: 6px;
                ">🖨️ Imprimir / Salvar PDF</button>
                <button id="pdf-btn-close" style="
                    background: rgba(255,255,255,0.1); color: #fff; border: none;
                    border-radius: 10px; padding: 8px 14px;
                    font-weight: 700; font-size: 0.85rem; cursor: pointer;
                ">✕ Fechar</button>
            </div>
        </div>
        <iframe id="pdf-iframe" style="flex:1; border:none; width:100%; background:#fff;"></iframe>
    `;

    document.body.appendChild(overlay);

    // Escreve o conteúdo no iframe (funciona em iOS sem popups)
    const iframe = overlay.querySelector('#pdf-iframe');
    iframe.onload = () => {
        try {
            // Remove botões internos do iframe para não duplicar
            const innerBar = iframe.contentDocument && iframe.contentDocument.querySelector('.action-bar');
            if (innerBar) innerBar.style.display = 'none';
        } catch(e) {}
    };
    // Usa srcdoc para máxima compatibilidade (iOS Safari >= 14 suporta)
    iframe.srcdoc = htmlContent;

    // Botão imprimir: chama window.print() dentro do iframe
    overlay.querySelector('#pdf-btn-print').onclick = () => {
        try {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
        } catch(e) {
            // Fallback: download como HTML
            const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `relatorio-${(periodLabel || 'periodo').replace(/[^a-zA-Z0-9]/g, '_')}.html`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        }
    };

    // Botão fechar
    overlay.querySelector('#pdf-btn-close').onclick = () => overlay.remove();
}

// ============ DASHBOARD ============
async function renderDashboard() {
    // Carrega dados em paralelo para máxima performance
    const [user, allTxs, masterConfig, familyMembers] = await Promise.all([
        db.getCurrentUser(),
        db.getTransactions(),
        db.getMaster(),
        db.getFamilyMembers()
    ]);

    const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
    const isCard = (t) => isCardTransaction(t, cardNames);

    
    const isVale = (t) => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));

    // Filtro para o mês atual (e, se escolhido, para um dia específico)
    const txs  = allTxs.filter(t => {
        const d = new Date(t.date);
        if (d.getMonth() !== Number(dashMonth) || d.getFullYear() !== Number(dashYear)) return false;
        if (dashDay !== 'all' && d.getDate() !== Number(dashDay)) return false;
        return true;
    });

    // Filtro para tudo ANTES do mês atual (Saldo Dinheiro Acumulado)
    const previousTxs = allTxs.filter(t => {
        const d = new Date(t.date);
        return d.getFullYear() < dashYear || (d.getFullYear() === dashYear && d.getMonth() < dashMonth);
    });

    // Helper para identificar gastos que não afetam o saldo dinheiro (Cartão e espelhos internos de poupança)
    const isExcludedFromCash = (t) => {
        if (t.category === 'Pagamento de Fatura') return false; // Pagamento de fatura DEVE afetar o dinheiro
        if (isInternalSavingsMirrorTx(t)) return true;
        return isCard(t);
    };

    // Cálculos Mês Atual
    const valeTxsMonth = txs.filter(isVale);
    const cashTxsMonth = txs.filter(t => !isVale(t) && !isExcludedFromCash(t));
    const cardTxsMonth = txs.filter(isCard);

    const valeIncomeMonth  = valeTxsMonth.filter(t => t.type === 'income').reduce((s,t) => s + t.amount, 0);
    const valeExpenseMonth = valeTxsMonth.filter(t => t.type === 'expense').reduce((s,t) => s + t.amount, 0);
    const valeBalanceMonth = valeIncomeMonth - valeExpenseMonth;

    // Pagamento de Fatura NUNCA é receita, mesmo se veio importado com type='income' (dados legados)
    const cashIncomeMonth  = cashTxsMonth.filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0);
    // Pagamento de Fatura (type='income') representa dinheiro SAINDO para pagar o cartão → conta como despesa de dinheiro
    const cashExpenseMonth = cashTxsMonth.filter(t => (t.type === 'expense' && t.category !== 'Pagamento de Fatura') || t.category === 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0);
    const cashBalanceMonth = cashIncomeMonth - cashExpenseMonth;
    
    // Card expenses (negative) – they should affect total expense but not cash balance
    const cardExpenseMonth = cardTxsMonth.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0);
    const cardIncomeMonth   = cardTxsMonth.filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0); 
    const cardBalanceMonth  = cardIncomeMonth - cardExpenseMonth;

    // Cálculos Acumulados (Apenas Dinheiro)
    // Pagamento de Fatura NUNCA é receita, mesmo se veio importado com type='income' (dados legados)
    const prevCashIncome  = previousTxs.filter(t => !isVale(t) && !isExcludedFromCash(t) && t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0);
    // Pagamento de Fatura (qualquer type) representa dinheiro SAINDO para pagar o cartão → conta como despesa acumulada
    const prevCashExpense = previousTxs.filter(t => !isVale(t) && !isExcludedFromCash(t) && (t.type === 'expense' || t.category === 'Pagamento de Fatura')).reduce((s,t) => s + t.amount, 0);
    const prevCashBalance = prevCashIncome - prevCashExpense;
    
    // Total Dinheiro = Saldo Anterior (Dinheiro) + Saldo Mês (Dinheiro)
    const grandTotalCash = prevCashBalance + cashBalanceMonth;

    // Saldo Vale Acumulado
    const prevValeIncome  = previousTxs.filter(isVale).filter(t => t.type === 'income').reduce((s,t) => s + t.amount, 0);
    const prevValeExpense = previousTxs.filter(isVale).filter(t => t.type === 'expense').reduce((s,t) => s + t.amount, 0);
    const prevValeBalance = prevValeIncome - prevValeExpense;
    const grandTotalVale  = prevValeBalance + valeBalanceMonth;

    const dreams = masterConfig && masterConfig.savingsGoals ? masterConfig.savingsGoals : [];

    // Contas bancárias cadastradas e encontradas
    const registeredAccounts = masterConfig && masterConfig.accounts ? masterConfig.accounts.map(a => typeof a === 'string' ? a : a.name).filter(Boolean) : [];
    const allKnownAccounts = new Set([...registeredAccounts]);
    allTxs.forEach(t => {
        const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
        if (m && !isCard(t)) {
            const name = m[1].trim();
            if (name && !name.startsWith('[')) allKnownAccounts.add(name);
        }
    });
    if (allKnownAccounts.size === 0) allKnownAccounts.add('Conta Principal');
    const sortedAccountsList = Array.from(allKnownAccounts).sort();

    // Cálculo da Reserva Total e por Banco (Investimentos - Resgates) - Total em toda a história
    const { totalSavings, bankSavings } = computeSavingsByBank(allTxs, dreams, sortedAccountsList);

    // Atualiza opções do select de banco no filtro do Dashboard
    const selDashBank = document.getElementById('dash-bank-select');
    if (selDashBank) {
        let bankOptionsHtml = '<option value="all">🏦 Todas as Contas</option>';
        sortedAccountsList.forEach(acc => {
            const isSel = dashSelectedBank === acc ? 'selected' : '';
            bankOptionsHtml += `<option value="${acc}" ${isSel}>🏦 ${acc}</option>`;
        });
        selDashBank.innerHTML = bankOptionsHtml;
    }

    // Calcula saldo individual de CADA banco (histórico acumulado)
    // Regra: tx com [conta: X] vai para X; tx sem tag vai para conta padrão (primeira da lista)
    const bankBalances = {};
    sortedAccountsList.forEach(accName => { bankBalances[accName] = 0; });

    allTxs.forEach(t => {
        if (isVale(t) || isExcludedFromCash(t)) return;
        const desc = t.description || '';
        const mAcc = desc.match(/\[conta:\s*([^\]]+)\]/i);
        const mOrigem = desc.match(/\[origem:\s*([^\]]+)\]/i);

        let targetAcc = null;

        if (mOrigem) {
            const ot = mOrigem[1].trim().toLowerCase();
            const found = sortedAccountsList.find(a => a.toLowerCase() === ot);
            if (found) targetAcc = found;
        }
        if (!targetAcc && mAcc) {
            const tag = mAcc[1].trim().toLowerCase();
            const found = sortedAccountsList.find(a => a.toLowerCase() === tag);
            targetAcc = found || sortedAccountsList[0];
        }
        if (!targetAcc) {
            targetAcc = sortedAccountsList[0];
        }

        if (bankBalances[targetAcc] === undefined) bankBalances[targetAcc] = 0;
        const val = t.type === 'income' && t.category !== 'Pagamento de Fatura' ? t.amount
                  : (t.type === 'expense' && t.category !== 'Pagamento de Fatura') || t.category === 'Pagamento de Fatura' ? -t.amount
                  : 0;
        bankBalances[targetAcc] += val;
    });

    // Barra de Badges/Cards horizontais com Conta Corrente + Reserva de cada banco
    const banksBadgesBar = document.getElementById('dash-banks-badges-bar');
    if (banksBadgesBar) {
        banksBadgesBar.innerHTML = sortedAccountsList.map(accName => {
            const bBal = bankBalances[accName] || 0;
            const bSav = bankSavings[accName] || 0;
            const isSelected = dashSelectedBank === accName;
            const borderStyle = isSelected
                ? 'border: 1px solid #3b82f6; background: rgba(59,130,246,0.2);'
                : 'border: 1px solid var(--border-glass); background: rgba(0,0,0,0.25);';
            const balColor = bBal > 0 ? 'var(--accent-green)' : bBal < 0 ? 'var(--accent-red)' : 'var(--text-secondary)';
            const savColor = bSav > 0 ? '#c084fc' : 'var(--text-muted)';
            return `
                <div class="dash-bank-pill" data-bank-name="${accName}" style="display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 0.75rem; border-radius: 10px; cursor: pointer; flex-shrink: 0; ${borderStyle} transition: all 0.2s ease;">
                    <div style="font-size: 0.95rem;">🏦</div>
                    <div>
                        <div style="font-size: 0.74rem; color: var(--text-secondary); font-weight: 600;">${accName}</div>
                        <div style="font-size: 0.8rem; font-weight: 700; color: ${balColor};">Conta: ${formatCurrency(bBal)}</div>
                        <div style="font-size: 0.7rem; font-weight: 600; color: ${savColor}; margin-top: 1px;">Reserva: ${formatCurrency(bSav)}</div>
                    </div>
                </div>
            `;
        }).join('');

        // Clique em cada badge para filtrar direto o banco
        banksBadgesBar.querySelectorAll('.dash-bank-pill').forEach(pill => {
            pill.onclick = async () => {
                const bName = pill.getAttribute('data-bank-name');
                if (dashSelectedBank === bName) {
                    dashSelectedBank = 'all';
                } else {
                    dashSelectedBank = bName;
                }
                if (selDashBank) selDashBank.value = dashSelectedBank;
                await renderDashboard();
            };
        });
    }

    // Se um banco específico estiver selecionado no Dashboard, ajusta o saldo exibido no Card Principal
    let displayedCashBalance = grandTotalCash;
    if (dashSelectedBank !== 'all' && bankBalances[dashSelectedBank] !== undefined) {
        displayedCashBalance = bankBalances[dashSelectedBank];
    }
    const accountsSubEl = document.getElementById('accounts-preview-sub');
    if (accountsSubEl) {
        if (dashSelectedBank !== 'all') {
            accountsSubEl.textContent = `🏦 ${dashSelectedBank}`;
        } else if (registeredAccounts.length > 0) {
            accountsSubEl.textContent = `${registeredAccounts.length} conta(s): ${registeredAccounts.slice(0, 2).join(', ')}${registeredAccounts.length > 2 ? '...' : ''}`;
        } else {
            accountsSubEl.textContent = 'Toque para gerenciar contas';
        }
    }

    // ── Card de Reserva / Poupança ───────────────────────────────────────────
    const savingsBanksEl = document.getElementById('savings-banks-preview');
    const savingsLabelEl = document.getElementById('savings-card-label');

    let displayedSavingsBalance = totalSavings;
    let savingsSubLabel = '';

    if (dashSelectedBank !== 'all') {
        displayedSavingsBalance = bankSavings[dashSelectedBank] || 0;
        savingsSubLabel = displayedSavingsBalance > 0
            ? `🏦 ${dashSelectedBank}`
            : `🏦 ${dashSelectedBank} · Sem reserva neste banco`;
    } else {
        // Todas as contas -> mostra resumo da reserva de cada banco separado
        savingsSubLabel = sortedAccountsList.map(a => `${a}: ${formatCurrency(bankSavings[a] || 0)}`).join(' · ');
    }

    // Atualiza label do card de reserva
    if (savingsLabelEl) {
        savingsLabelEl.textContent = dashSelectedBank !== 'all' ? `Reserva (${dashSelectedBank})` : 'Total em Reserva';
    }
    if (savingsBanksEl) {
        savingsBanksEl.textContent = savingsSubLabel;
    }

    document.getElementById('current-group-name').textContent = user ? user.familyName : 'AL Soluções Web';

    const totalBalanceEl = document.getElementById('total-balance');
    animateValue(totalBalanceEl, displayedCashBalance);

    if (dashSelectedBank !== 'all') {
        const lbl = document.querySelector('#card-clickable-accounts .label');
        if (lbl) lbl.textContent = `Saldo (${dashSelectedBank})`;
    } else {
        const lbl = document.querySelector('#card-clickable-accounts .label');
        if (lbl) lbl.textContent = 'Saldo em Contas';
    }

    const cardBalanceEl = document.getElementById('card-balance');
    animateValue(cardBalanceEl, cardExpenseMonth);

    const valeBalanceEl = document.getElementById('vale-balance');
    animateValue(valeBalanceEl, grandTotalVale);

    const grandTotalEl = document.getElementById('grand-total-balance');
    if (grandTotalEl) {
        animateValue(grandTotalEl, grandTotalCash);
    }
    
    const savingsTotalBalanceEl = document.getElementById('savings-total-balance');
    animateValue(savingsTotalBalanceEl, displayedSavingsBalance);
    
    // Resumo de Receitas/Despesas totais do mês (D+V)
    // Poupança/Investimento NÃO é despesa de consumo (é patrimônio/reserva guardada)
    const isPoupanca = t => t.category === 'Investimento/Poupança' || t.category === 'Resgate de Investimento';
    const cashExpenseMonthNoFatura = cashTxsMonth.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura' && !isPoupanca(t)).reduce((s,t) => s + t.amount, 0);
    const totalIncomeMonth = cashIncomeMonth + valeIncomeMonth + cardIncomeMonth;

    // O total de despesas do mês é composto por: despesas em dinheiro/débito + despesas em vale + compras no cartão do mês (excluindo transferências para poupança)
    const totalExpenseMonth = cashExpenseMonthNoFatura + valeExpenseMonth + cardExpenseMonth;

    animateValue(document.getElementById('total-income'), totalIncomeMonth);
    animateValue(document.getElementById('total-expense'), totalExpenseMonth);

    renderMultipleGoals(txs, totalSavings, masterConfig, allTxs);
    updateWeeklySavingsAchievement(allTxs, masterConfig);
    updateDailyChart(txs, dashMonth, dashYear);

    // Lógica do Maior Gasto do Mês (Ignora Poupança/Investimento)
    const biggestExpenseContainer = document.getElementById('biggest-expense');
    const expensesMonth = txs.filter(t => t.type === 'expense' && !isPoupanca(t));
    if (expensesMonth.length > 0) {
        const biggestTx = expensesMonth.reduce((max, t) => t.amount > max.amount ? t : max, expensesMonth[0]);
        let cleanDesc = biggestTx.description || biggestTx.category;
        cleanDesc = cleanDesc.replace(/\s*\[IMP:[^\]]+\]/g, '').replace(' [VA]', '');
        biggestExpenseContainer.innerHTML = `
            <div class="biggest-expense-item">
                <div class="t-main" style="gap: 0.5rem;">
                    <div class="t-icon" style="width: 36px; height: 36px;">${getCategoryIcon(biggestTx.category)}</div>
                    <div class="t-info">
                        <span class="t-desc" style="font-size: 0.95rem;">${cleanDesc}</span>
                        <span class="t-meta">${new Date(biggestTx.date).toLocaleDateString('pt-BR')}</span>
                    </div>
                </div>
                <div class="t-amount expense">${formatCurrency(biggestTx.amount)}</div>
            </div>
        `;
    } else {
        biggestExpenseContainer.innerHTML = '<p class="label">Nenhum gasto registrado.</p>';
    }

    const prevMonth = dashMonth === 0 ? 11 : dashMonth - 1;
    const prevYear  = dashMonth === 0 ? dashYear - 1 : dashYear;
    const dashPrevTxs = allTxs.filter(t => {
        const d = new Date(t.date);
        return d.getMonth() === Number(prevMonth) && d.getFullYear() === Number(prevYear);
    }).sort((a, b) => new Date(b.date) - new Date(a.date));
    
    const insights = generateSmartInsights(txs, dashPrevTxs, masterConfig.monthlyGoal || 0);
    
    // Atualiza o Card Inteligente (Início)
    const smartAlertCard = document.getElementById('smart-alert-container');
    const smartAlertText = document.getElementById('smart-alert-text');
    if (insights.length > 0) {
        // Pega o insight mais importante (geralmente o primeiro que é perigo/aviso)
        const topInsight = insights.find(i => i.type === 'danger') || insights.find(i => i.type === 'warning') || insights[0];
        smartAlertText.innerHTML = topInsight.text;
        smartAlertCard.style.display = 'block';
    } else {
        smartAlertCard.style.display = 'none';
    }

    // Sort by date descending (newest first) before rendering
    const txsSorted = [...txs].sort((a, b) => new Date(b.date) - new Date(a.date));
    renderTransactionList(txsSorted, familyMembers, masterConfig);
    updateDashboardCategoryChart(txs);
    updateDashboardTrendChart(allTxs);
}

function renderTransactionList(txs, familyMembers, masterConfig) {
    const container = document.getElementById('recent-transactions');
    if (txs.length === 0) {
        container.innerHTML = '<p class="label" style="text-align:center;padding:2rem">Nenhum lançamento neste mês.</p>';
        return;
    }
    const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
    container.innerHTML = txs.map((t, index) => {
        let cleanDesc = t.description || '';
        cleanDesc = cleanDesc.replace(/\s*\[imp:[^\]]+\]/gi, '').replace(' [VA]', '');
        
        let accountBadge = '';
        const accMatch = cleanDesc.match(/\[conta:\s*([^\]]+)\]/i);
        if (accMatch) {
            accountBadge = `<span class="label" style="font-size:0.6rem;background:var(--surface-border);color:var(--text-primary);padding:2px 6px;border-radius:4px;margin-left:5px"><i data-lucide="credit-card" style="width:10px;height:10px;display:inline-block;vertical-align:middle;margin-right:2px"></i>${accMatch[1]}</span>`;
            cleanDesc = cleanDesc.replace(/\s*\[conta:[^\]]+\]/gi, '');
        }

        let reservaBadge = '';
        const resMatch = cleanDesc.match(/\[reserva:\s*([^\]]+)\]/i);
        if (resMatch) {
            reservaBadge = `<span class="label" style="font-size:0.6rem;background:rgba(168,85,247,0.2);border:1px solid rgba(168,85,247,0.4);color:#c084fc;padding:2px 6px;border-radius:4px;margin-left:5px">💰 Reserva: ${resMatch[1]}</span>`;
            cleanDesc = cleanDesc.replace(/\s*\[reserva:[^\]]+\]/gi, '');
        }
        const poupMatch = cleanDesc.match(/\[poupan[çc]a:\s*([^\]]+)\]/i);
        if (poupMatch) {
            if (!reservaBadge) {
                reservaBadge = `<span class="label" style="font-size:0.6rem;background:rgba(168,85,247,0.2);border:1px solid rgba(168,85,247,0.4);color:#c084fc;padding:2px 6px;border-radius:4px;margin-left:5px">🎯 ${poupMatch[1]}</span>`;
            }
            cleanDesc = cleanDesc.replace(/\s*\[poupan[çc]a:[^\]]+\]/gi, '');
        }

        const isVale = t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));
        const isCard = isCardTransaction(t, cardNames);

        
        // Buscar o nome de quem lançou
        const member = (familyMembers || []).find(m => m.email.toLowerCase() === (t.user_id || '').toLowerCase());
        const launcherName = member ? member.name : (t.user_id && t.user_id !== 'unknown' ? t.user_id.split('@')[0] : 'Sistema');
        
        const delayMs = index * 55;
        return `
        <div class="transaction-item" data-id="${t.id}" style="animation-delay: ${delayMs}ms; animation-duration: 0.5s;">
            <div class="t-main">
                <div class="t-icon">${getCategoryIcon(t.category)}</div>
                <div class="t-info">
                    <span class="t-desc">
                        ${cleanDesc}
                        ${isVale ? '<span class="label" style="font-size:0.6rem;background:var(--accent-orange);color:white;padding:2px 4px;border-radius:4px;margin-left:5px">VALE</span>' : ''}
                        ${isCard ? '<span class="label" style="font-size:0.6rem;background:linear-gradient(135deg,#818cf8,#6366f1);color:white;padding:2px 6px;border-radius:4px;margin-left:5px">💳 CARTÃO</span>' : ''}
                        ${accountBadge}
                        ${reservaBadge}
                    </span>
                    <span class="t-meta">${new Date(t.date).toLocaleDateString('pt-BR')} · ${t.category} · Lançado por: ${launcherName}</span>
                </div>
            </div>
            <div class="t-amount ${t.type}">${t.type === 'income' ? '+ ' : '- '}${formatCurrency(t.amount)}</div>
            <div class="t-actions">
                <button class="btn-change-acc" data-change-acc="${t.id}" title="Alterar Conta Bancária / Cartão" style="background: none; border: none; color: var(--text-secondary); cursor: pointer; padding: 4px; margin-right: 4px;"><i data-lucide="landmark" style="width: 15px; height: 15px;"></i></button>
                <button class="btn-delete" data-delete="${t.id}"><i data-lucide="trash-2"></i></button>
            </div>
        </div>
        `;
    }).join('');
    lucide.createIcons();
}

// ============ INSIGHTS ============
async function renderInsights() {
    const prevMonth = insightsMonth === 0 ? 11 : insightsMonth - 1;
    const prevYear  = insightsMonth === 0 ? insightsYear - 1 : insightsYear;

    // Carrega tudo em paralelo usando o cache de transações
    const [allTxs, masterConfig] = await Promise.all([
        db.getTransactions(),
        db.getMaster()
    ]);

    // Filtra em memória — sem novas requisições de rede
    const txs = allTxs.filter(t => {
        const d = new Date(t.date);
        return d.getMonth() === Number(insightsMonth) && d.getFullYear() === Number(insightsYear);
    });
    const prevTxs = allTxs.filter(t => {
        const d = new Date(t.date);
        return d.getMonth() === Number(prevMonth) && d.getFullYear() === Number(prevYear);
    });

    const isPoupanca = t => t.category === 'Investimento/Poupança' || t.category === 'Resgate de Investimento';
    const expense = txs.filter(t => t.type === 'expense' && !isPoupanca(t)).reduce((s,t) => s + t.amount, 0);
    const prevExpense = prevTxs.filter(t => t.type === 'expense' && !isPoupanca(t)).reduce((s,t) => s + t.amount, 0);

    document.getElementById('comp-current').textContent  = formatCurrency(expense);
    document.getElementById('comp-previous').textContent = formatCurrency(prevExpense);

    const diff = expense - prevExpense;
    const diffVal = document.getElementById('comp-diff-value');
    document.getElementById('comp-diff-label').textContent = diff > 0 ? 'Aumento:' : 'Economia:';
    diffVal.textContent  = formatCurrency(Math.abs(diff));
    diffVal.style.color  = diff > 0 ? 'var(--accent-red)' : 'var(--accent-green)';

    const categories = {};
    txs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura' && t.category !== 'Cartão de Crédito' && !isPoupanca(t)).forEach(t => {
        categories[t.category] = (categories[t.category] || 0) + t.amount;
    });

    updateCategoryChart(categories);
    renderTopCategories(categories, expense);

    // Assistente Financeiro na aba Análise
    const insights = generateSmartInsights(txs, prevTxs, masterConfig.monthlyGoal || 0);
    const insightsList = document.getElementById('ai-insights-list');
    
    if (insights.length > 0) {
        insightsList.innerHTML = insights.map(i => `
            <div class="ai-insight-item ${i.type}">
                <i data-lucide="${i.icon}"></i>
                <p>${i.text}</p>
            </div>
        `).join('');
    } else {
        insightsList.innerHTML = `<div class="ai-insight-item"><i data-lucide="info"></i><p>Ainda não há dados suficientes para gerar insights neste mês.</p></div>`;
    }
    lucide.createIcons();

    // Busca dica personalizada do Gemini
    await fetchGeminiFinancialTip(txs, prevTxs, masterConfig);

    // Botão de atualizar dica IA
    const btnRefresh = document.getElementById('btn-refresh-ai');
    if (btnRefresh) {
        btnRefresh.onclick = async () => {
            btnRefresh.disabled = true;
            await fetchGeminiFinancialTip(txs, prevTxs, masterConfig, true);
            btnRefresh.disabled = false;
        };
    }
}

// ============ INSIGHTS TABS & INSTALLMENT REPORT ============
let currentInstFilter = '';

function setupInsightsTabs() {
    const btnSummary = document.getElementById('btn-insights-summary');
    const btnInstallments = document.getElementById('btn-insights-installments');
    const summaryContent = document.getElementById('insights-summary-content');
    const installmentsContent = document.getElementById('insights-installments-content');
    const instFilter = document.getElementById('inst-account-filter');

    if (!btnSummary || !btnInstallments) return;

    btnSummary.onclick = () => {
        btnSummary.classList.add('active');
        btnInstallments.classList.remove('active');
        summaryContent.classList.remove('hidden');
        installmentsContent.classList.add('hidden');
    };

    btnInstallments.onclick = async () => {
        btnSummary.classList.remove('active');
        btnInstallments.classList.add('active');
        summaryContent.classList.add('hidden');
        installmentsContent.classList.remove('hidden');
        await renderInstallmentsReport(true);
    };

    if (instFilter) {
        instFilter.onchange = async (e) => {
            currentInstFilter = e.target.value;
            await renderInstallmentsReport(false);
        };
    }
}

function cleanInstallmentDescription(desc) {
    if (!desc) return '';
    let clean = desc.replace(/\b\d{1,3}\s*\/\s*\d{1,3}\b/g, '');
    clean = clean.replace(/parc(?:ela)?\s*\d{1,3}\s*(?:de|\/)\s*\d{1,3}/i, '');
    clean = clean.replace(/\d{1,3}\s*de\s*\d{1,3}\s*(?:x|parc)/i, '');
    return clean.replace(/\s+/g, ' ').trim();
}

async function renderInstallmentsReport(updateFilterOptions = true) {
    const allTxs = await db.getTransactions();
    const installmentGroups = {};

    allTxs.forEach(t => {
        if (t.deleted) return;
        
        let desc = t.description || '';
        const accMatch = desc.match(/\[conta:\s*([^\]]+)\]/i);
        const cardOrAccount = accMatch ? accMatch[1].trim() : (desc.toLowerCase().includes('[cartão]') ? 'Cartão' : (desc.toLowerCase().includes('[va]') ? 'Vale' : 'Dinheiro'));
        
        let cleanForPattern = desc.replace(/\s*\[imp:[^\]]+\]/gi, '').replace(/\s*\[conta:[^\]]+\]/gi, '').replace(/\s*\[cartão\]/gi, '').replace(/\s*\[va\]/gi, '').trim();
        
        const inst = detectInstallmentPattern(cleanForPattern);
        if (!inst) return;
        
        const cleanDesc = cleanInstallmentDescription(cleanForPattern);
        
        const txDate = new Date(t.date);
        const startDate = new Date(txDate);
        startDate.setMonth(startDate.getMonth() - (inst.current - 1));
        const startYear = startDate.getFullYear();
        const startMonth = startDate.getMonth();
        
        const groupKey = `${cleanDesc}|${cardOrAccount}|${inst.total}|${startYear}-${startMonth}`;
        
        if (!installmentGroups[groupKey]) {
            installmentGroups[groupKey] = {
                key: groupKey,
                baseDescription: cleanDesc,
                cardOrAccount: cardOrAccount,
                totalInstallments: inst.total,
                category: t.category,
                type: t.type,
                installments: [],
                startYear: startYear,
                startMonth: startMonth
            };
        }
        installmentGroups[groupKey].installments.push({
            id: t.id,
            current: inst.current,
            amount: t.amount,
            date: t.date
        });
    });

    if (updateFilterOptions) {
        const instAccounts = new Set();
        Object.values(installmentGroups).forEach(g => {
            if (g.cardOrAccount) instAccounts.add(g.cardOrAccount);
        });

        const instFilter = document.getElementById('inst-account-filter');
        if (instFilter) {
            const oldVal = currentInstFilter;
            instFilter.innerHTML = '<option value="">💳 Todas as Contas/Cartões</option>' +
                Array.from(instAccounts).sort().map(acc => `<option value="${acc}">${acc}</option>`).join('');
            if (instAccounts.has(oldVal)) {
                instFilter.value = oldVal;
            } else {
                instFilter.value = '';
                currentInstFilter = '';
            }
        }
    }

    let groups = Object.values(installmentGroups);
    if (currentInstFilter) {
        groups = groups.filter(g => g.cardOrAccount === currentInstFilter);
    }

    groups.sort((a, b) => {
        const dateA = new Date(a.startYear, a.startMonth, 1);
        const dateB = new Date(b.startYear, b.startMonth, 1);
        return dateB - dateA;
    });

    let globalTotalRemaining = 0;
    let globalTotalContracted = 0;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const groupRenderData = groups.map(g => {
        g.installments.sort((a, b) => a.current - b.current);

        const averageAmount = g.installments.reduce((sum, inst) => sum + inst.amount, 0) / g.installments.length;
        const totalAmount = averageAmount * g.totalInstallments;

        const paidInstallments = g.installments.filter(inst => {
            const instDate = new Date(inst.date);
            instDate.setHours(0,0,0,0);
            return instDate <= today;
        });

        const paidCount = paidInstallments.length;
        const paidAmount = paidInstallments.reduce((sum, inst) => sum + inst.amount, 0);

        const remainingCount = g.totalInstallments - paidCount;
        const remainingAmount = totalAmount - paidAmount;

        globalTotalContracted += totalAmount;
        globalTotalRemaining += Math.max(0, remainingAmount);

        const futureInstallments = g.installments.filter(inst => {
            const instDate = new Date(inst.date);
            instDate.setHours(0,0,0,0);
            return instDate > today;
        }).sort((a,b) => new Date(a.date) - new Date(b.date));

        const nextInst = futureInstallments[0] || null;

        return {
            ...g,
            totalAmount,
            paidCount,
            paidAmount,
            remainingCount,
            remainingAmount: Math.max(0, remainingAmount),
            nextInst
        };
    });

    document.getElementById('inst-summary-remaining').textContent = formatCurrency(globalTotalRemaining);
    document.getElementById('inst-summary-total').textContent = formatCurrency(globalTotalContracted);

    const listContainer = document.getElementById('installments-report-list');
    if (groupRenderData.length === 0) {
        listContainer.innerHTML = '<p class="label" style="text-align:center;padding:2rem">Nenhum parcelamento ativo encontrado.</p>';
        return;
    }

    listContainer.innerHTML = groupRenderData.map(g => {
        const progressPercent = Math.min(100, Math.round((g.paidCount / g.totalInstallments) * 100));
        
        let nextInfo = '<span style="color: var(--accent-green); font-weight: 600;">Finalizado!</span>';
        if (g.nextInst) {
            const nextDateStr = new Date(g.nextInst.date).toLocaleDateString('pt-BR');
            nextInfo = `Prox: parc ${g.nextInst.current} em ${nextDateStr} (${formatCurrency(g.nextInst.amount)})`;
        }

        const cardBadge = g.cardOrAccount ? `<span class="label" style="font-size:0.65rem;background:rgba(255,255,255,0.06);color:var(--text-primary);padding:3px 8px;border-radius:6px;"><i data-lucide="credit-card" style="width:11px;height:11px;display:inline-block;vertical-align:middle;margin-right:3px"></i>${g.cardOrAccount}</span>` : '';
        const catBadge = `<span class="label" style="font-size:0.65rem;background:rgba(99,102,241,0.15);color:#818cf8;padding:3px 8px;border-radius:6px;">${g.category}</span>`;

        return `
        <div class="glass-card" style="padding: 1rem; border: 1px solid var(--border-glass); background: rgba(255,255,255,0.02); border-radius: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 0.6rem;">
                <div>
                    <h4 style="margin: 0; font-size: 0.95rem; color: #fff; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
                        ${g.baseDescription}
                        ${cardBadge}
                        ${catBadge}
                    </h4>
                    <span style="font-size: 0.75rem; color: var(--text-muted); display: block; margin-top: 3px;">
                        ${nextInfo}
                    </span>
                </div>
                <button class="btn-delete-installment-series" data-key="${g.key}" style="background: none; border: none; color: var(--accent-red); cursor: pointer; padding: 6px; border-radius: 8px; display: flex; align-items: center; justify-content: center; transition: all 0.2s;" title="Excluir série inteira" onmouseover="this.style.background='rgba(244,63,94,0.1)'" onmouseout="this.style.background='none'">
                    <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                </button>
            </div>

            <!-- Progress bar -->
            <div style="margin: 0.75rem 0 0.5rem;">
                <div style="display: flex; justify-content: space-between; font-size: 0.75rem; color: var(--text-secondary); margin-bottom: 0.25rem;">
                    <span>Progresso: <strong>${g.paidCount}/${g.totalInstallments}</strong> parc</span>
                    <span><strong>${progressPercent}%</strong></span>
                </div>
                <div style="width: 100%; height: 6px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                    <div style="width: ${progressPercent}%; height: 100%; background: linear-gradient(90deg, #6366f1, #a855f7); border-radius: 3px;"></div>
                </div>
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-top: 0.6rem; padding-top: 0.6rem; border-top: 1px solid rgba(255,255,255,0.04);">
                <div>
                    <span style="font-size: 0.65rem; color: var(--text-secondary); display: block;">Total Contratado</span>
                    <strong style="font-size: 0.85rem; color: #fff;">${formatCurrency(g.totalAmount)}</strong>
                </div>
                <div style="text-align: right;">
                    <span style="font-size: 0.65rem; color: var(--text-secondary); display: block;">Saldo Restante</span>
                    <strong style="font-size: 0.85rem; color: var(--accent-blue);">${formatCurrency(g.remainingAmount)}</strong>
                </div>
            </div>
        </div>
        `;
    }).join('');

    lucide.createIcons();

    // Hook delete series events
    document.querySelectorAll('.btn-delete-installment-series').forEach(btn => {
        btn.onclick = async (e) => {
            const targetBtn = e.currentTarget;
            const groupKey = targetBtn.dataset.key;
            const group = installmentGroups[groupKey];
            if (!group) return;

            if (confirm(`⚠️ EXCLUSÃO EM LOTE:\n\nDeseja realmente excluir TODAS as ${group.installments.length} parcelas salvas para "${group.baseDescription}"?\n\nEsta ação removerá permanentemente todos estes lançamentos do banco de dados.`)) {
                targetBtn.disabled = true;
                targetBtn.innerHTML = '<i data-lucide="loader" class="spin" style="width:16px;height:16px;"></i>';
                lucide.createIcons();

                let deleted = 0;
                let errors = 0;

                for (const inst of group.installments) {
                    try {
                        await db.deleteTransaction(inst.id);
                        deleted++;
                    } catch(err) {
                        console.error('Error deleting transaction in series:', err);
                        errors++;
                    }
                }

                if (errors > 0) {
                    alert(`${deleted} parcelas excluídas com sucesso. ${errors} falharam.`);
                } else {
                    alert(`✅ Todas as ${deleted} parcelas de "${group.baseDescription}" foram excluídas com sucesso!`);
                }

                await renderDashboard();
                await renderInstallmentsReport();
            }
        };
    });
}

// ============ GEMINI AI FINANCIAL TIP ============
function generateLocalFallbackTip({ totalExp, totalInc, balance, topCat, prevExp, monthlyGoal }) {
    const exp = Number(totalExp || 0);
    const inc = Number(totalInc || 0);
    const bal = Number(balance || 0);
    const prev = Number(prevExp || 0);
    const goal = Number(monthlyGoal || 0);
    const fmt = (v) => formatCurrency(v);

    if (exp === 0 && inc === 0) {
        return '📊 Ainda não há lançamentos neste mês. Comece registrando suas receitas e despesas para receber dicas personalizadas!';
    }
    if (bal < 0) {
        return `🚨 Atenção: o saldo do mês está negativo em ${fmt(Math.abs(bal))}. Revise seus gastos urgentemente e evite novas despesas até equilibrar as contas.`;
    }
    if (goal > 0 && exp > goal) {
        const excesso = exp - goal;
        return `⚠️ Você ultrapassou sua meta mensal em ${fmt(excesso)}. Corte gastos na categoria "${topCat || 'principal'}" para voltar ao planejamento.`;
    }
    if (prev > 0 && exp > prev * 1.2) {
        const aumento = ((exp - prev) / prev * 100).toFixed(0);
        return `📈 Seus gastos aumentaram ${aumento}% em relação ao mês passado. O maior gasto foi em "${topCat || 'diversas categorias'}". Vale a pena revisar!`;
    }
    if (prev > 0 && exp < prev * 0.85) {
        const economia = prev - exp;
        return `🎉 Parabéns! Você economizou ${fmt(economia)} comparado ao mês passado. Continue assim e coloque o excedente na sua reserva de emergência!`;
    }
    if (bal > 0 && inc > 0) {
        const pct = ((bal / inc) * 100).toFixed(0);
        if (Number(pct) >= 20) {
            return `✅ Ótimo! Você está guardando ${pct}% da sua renda este mês. Considere direcionar parte para investimentos ou reserva de emergência.`;
        }
        return `💡 Seu saldo é ${fmt(bal)} — experimente reduzir gastos em "${topCat || 'sua maior categoria'}" para aumentar o que sobra no final do mês.`;
    }
    return `💰 Continue registrando seus gastos diariamente para ter uma visão completa das suas finanças e receber dicas mais precisas!`;
}

async function fetchGeminiFinancialTip(txs, prevTxs, masterConfig, forceRefresh = false) {
    const tipBox = document.getElementById('ai-gemini-tip');
    if (!tipBox) return;

    // Evita chamar de novo se já tem dica (a menos que force)
    if (!forceRefresh && tipBox.dataset.loaded === 'true') return;

    tipBox.dataset.loaded = 'false';
    tipBox.innerHTML = `<i data-lucide="loader" class="spin" style="color:#a78bfa; flex-shrink:0;"></i><p style="margin:0; font-size:0.82rem; color: var(--text-secondary); line-height:1.6;">Consultando Assistente IA...</p>`;
    lucide.createIcons();

    try {
        // Monta resumo financeiro
        const expenses = txs.filter(t => t.type === 'expense');
        const incomes  = txs.filter(t => t.type === 'income');
        const totalExp = expenses.reduce((s,t) => s + t.amount, 0);
        const totalInc = incomes.reduce((s,t) => s + t.amount, 0);
        const balance  = totalInc - totalExp;

        const catMap = {};
        expenses.forEach(t => catMap[t.category] = (catMap[t.category] || 0) + t.amount);
        const catSorted = Object.entries(catMap).sort((a,b) => b[1]-a[1]);
        const catSummary = catSorted.slice(0, 5).map(([c,v]) => `${c}: R$${v.toFixed(2)}`).join(', ');
        const topCat = catSorted[0]?.[0] || '';
        const prevExp = prevTxs.filter(t => t.type === 'expense').reduce((s,t) => s + t.amount, 0);
        const monthlyGoal = masterConfig.monthlyGoal || 0;

        let tip = null;
        try {
            const res = await fetch('/api/ai-tip', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ totalExp, totalInc, balance, catSummary, topCat, prevExp, monthlyGoal })
            });
            if (res.ok) {
                const data = await res.json();
                tip = data.tip;
            }
        } catch (fetchErr) {
            console.warn('API /api/ai-tip indisponível, usando fallback inteligente local:', fetchErr);
        }

        if (!tip) {
            tip = generateLocalFallbackTip({ totalExp, totalInc, balance, topCat, prevExp, monthlyGoal });
        }

        tipBox.dataset.loaded = 'true';
        tipBox.innerHTML = `
            <div style="flex-shrink:0; width:32px; height:32px; border-radius:8px; background: linear-gradient(135deg, #6366f1, #a855f7); display:flex; align-items:center; justify-content:center;">
                <i data-lucide="sparkles" style="width:16px; height:16px; color:#fff;"></i>
            </div>
            <p style="margin:0; font-size:0.84rem; color: var(--text-primary); line-height:1.65; font-weight: 400;">${tip}</p>
        `;
        lucide.createIcons();
    } catch (err) {
        console.error('Erro ao processar dica de IA:', err);
        const fallbackTip = '💡 Dica: Acompanhe seus gastos por categoria semanalmente para manter o controle total do orçamento.';
        tipBox.dataset.loaded = 'true';
        tipBox.innerHTML = `
            <div style="flex-shrink:0; width:32px; height:32px; border-radius:8px; background: linear-gradient(135deg, #6366f1, #a855f7); display:flex; align-items:center; justify-content:center;">
                <i data-lucide="sparkles" style="width:16px; height:16px; color:#fff;"></i>
            </div>
            <p style="margin:0; font-size:0.84rem; color: var(--text-primary); line-height:1.65; font-weight: 400;">${fallbackTip}</p>
        `;
        lucide.createIcons();
    }
}

function renderTopCategories(categories, total) {
    const container = document.getElementById('top-categories');
    const sorted = Object.entries(categories).sort((a,b) => b[1] - a[1]);
    if (sorted.length === 0) {
        container.innerHTML = '<p class="label" style="text-align:center;padding:1rem">Sem gastos neste mês</p>';
        return;
    }
    const colors = ['#38bdf8','#818cf8','#4ade80','#fb7185','#fbbf24','#a78bfa'];
    container.innerHTML = sorted.map(([cat, val], i) => {
        const pct = total > 0 ? Math.round((val / total) * 100) : 0;
        return `
        <div class="top-cat-item">
            <div class="top-cat-header">
                <span>${cat}</span>
                <span style="font-weight:700">${formatCurrency(val)}</span>
            </div>
            <div class="top-cat-bar">
                <div class="top-cat-fill" style="width:${pct}%;background:${colors[i % colors.length]}"></div>
            </div>
            <span class="label">${pct}% dos gastos</span>
        </div>`;
    }).join('');
}

function updateCategoryChart(categories) {
    const el = document.getElementById('categoryChart');
    if (!el) return;
    const ctx = el.getContext('2d');
    const labels = Object.keys(categories);
    const data   = Object.values(categories);
    if (categoryChart) categoryChart.destroy();
    categoryChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels.length ? labels : ['Vazio'],
            datasets: [{ data: data.length ? data : [1],
                backgroundColor: ['#38bdf8','#818cf8','#4ade80','#fb7185','#fbbf24','#a78bfa'],
                borderWidth: 0, spacing: 5 }]
        },
        options: { responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position:'bottom', labels:{ color:'#94a3b8', font:{ size:10 } } } },
            cutout: '70%' }
    });
}

// Gráficos Exclusivos do Cartão de Crédito
function updateCardCategoryChart(categories) {
    const el = document.getElementById('cardCategoryChart');
    if (!el) return;
    const ctx = el.getContext('2d');
    const labels = Object.keys(categories);
    const data   = Object.values(categories);
    if (cardCategoryChart) cardCategoryChart.destroy();
    cardCategoryChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels.length ? labels : ['Sem compras no cartão'],
            datasets: [{
                data: data.length ? data : [1],
                backgroundColor: ['#818cf8', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ef4444', '#14b8a6'],
                borderWidth: 0,
                spacing: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { color: '#94a3b8', font: { size: 10 } }
                }
            },
            cutout: '65%'
        }
    });
}

function updateCardInvoiceTrendChart(allCardTxs, selectedMonth, selectedYear) {
    const el = document.getElementById('cardInvoiceTrendChart');
    if (!el) return;
    const ctx = el.getContext('2d');
    
    // Gerar últimos 6 meses até o mês selecionado
    const labels = [];
    const invoiceTotals = [];
    const paymentTotals = [];
    const monthNamesShort = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

    for (let i = 5; i >= 0; i--) {
        const d = new Date(selectedYear, selectedMonth - i, 1);
        const m = d.getMonth();
        const y = d.getFullYear();
        labels.push(`${monthNamesShort[m]}/${String(y).slice(2)}`);

        const txsInM = allCardTxs.filter(t => {
            const td = new Date(t.date);
            return td.getMonth() === m && td.getFullYear() === y;
        });

        const compras = txsInM.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura').reduce((s, t) => s + t.amount, 0);
        const pagtos = txsInM.filter(t => t.category === 'Pagamento de Fatura' || t.type === 'income').reduce((s, t) => s + t.amount, 0);

        invoiceTotals.push(compras);
        paymentTotals.push(pagtos);
    }

    if (cardInvoiceTrendChart) cardInvoiceTrendChart.destroy();
    cardInvoiceTrendChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Compras',
                    data: invoiceTotals,
                    backgroundColor: 'rgba(239, 68, 68, 0.75)',
                    borderRadius: 6
                },
                {
                    label: 'Pagamentos',
                    data: paymentTotals,
                    backgroundColor: 'rgba(16, 185, 129, 0.75)',
                    borderRadius: 6
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'top',
                    labels: { color: '#94a3b8', font: { size: 10 } }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: { color: '#94a3b8', font: { size: 10 } }
                },
                y: {
                    grid: { color: 'rgba(255, 255, 255, 0.05)' },
                    ticks: {
                        color: '#94a3b8',
                        font: { size: 9 },
                        callback: (v) => 'R$' + v
                    }
                }
            }
        }
    });
}

// ============ MASTER PANEL ============
function setupMasterPanel() {
    const modal      = document.getElementById('modal-master');
    const loginStage = document.getElementById('master-login');
    const panelStage = document.getElementById('master-panel');
    const superadminStage = document.getElementById('superadmin-panel');

    document.getElementById('master-btn').onclick = async () => {
        const user = await db.getCurrentUser();
        if (!isLicenseAdmin(user) && user?.role !== 'superadmin') {
            alert('Somente o usuário autorizado pode ajustar a licença.');
            return;
        }
        modal.classList.add('active');
        loginStage.classList.remove('hidden');
        panelStage.classList.add('hidden');
        if (superadminStage) superadminStage.classList.add('hidden');
        document.getElementById('master-password').value = '';
        
        if (user && user.role !== 'superadmin') {
            const master = await db.getMaster();
            document.getElementById('master-monthly-goal').value = master.monthlyGoal || '';
            if (document.getElementById('master-weekly-savings-goal')) {
                document.getElementById('master-weekly-savings-goal').value = master.weeklySavingsGoal || '';
            }
            // Carregar número do WhatsApp
            const waInput = document.getElementById('master-whatsapp-number');
            if (waInput) waInput.value = master.whatsappContact || '';
            const licenseInput = document.getElementById('master-license-expires');
            const datePicker = document.getElementById('master-license-date-picker');
            if (licenseInput) {
                licenseInput.value = formatDateForInput(master.expiresAt || '');
                // Sync date picker when text field changes
                licenseInput.oninput = () => {
                    const iso = parseDateInput(licenseInput.value);
                    if (iso && datePicker) datePicker.value = iso;
                };
            }
            if (datePicker) {
                datePicker.value = master.expiresAt || '';
                // Sync text field when date picker changes
                datePicker.onchange = () => {
                    if (datePicker.value && licenseInput) {
                        licenseInput.value = formatDateForInput(datePicker.value);
                    }
                };
            }
            // Show/hide license buttons for admin only
            ['btn-extend-30days','btn-extend-60days','btn-extend-90days','btn-update-license'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.style.display = isLicenseAdmin(user) ? '' : 'none';
            });
        }
    };

    document.getElementById('btn-master-login').onclick = async () => {
        const password = document.getElementById('master-password').value;
        const isValid = await db.verifyMasterPassword(password);
        if (isValid) {
            const user = await db.getCurrentUser();
            if (!isLicenseAdmin(user) && user?.role !== 'superadmin') {
                alert('Somente o usuário autorizado pode ajustar a licença.');
                return;
            }
            loginStage.classList.add('hidden');
            if (user && user.role === 'superadmin') {
                panelStage.classList.add('hidden');
                if (superadminStage) {
                    superadminStage.classList.remove('hidden');
                    await renderSuperadminPanel();
                }
            } else {
                panelStage.classList.remove('hidden');
                if (superadminStage) superadminStage.classList.add('hidden');
                ['btn-extend-30days','btn-extend-60days','btn-extend-90days','btn-update-license'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.style.display = isLicenseAdmin(user) ? '' : 'none';
                });
                await renderAuthorizedList();
            }
        } else {
            alert('Senha incorreta!');
        }
    };

    document.getElementById('btn-logout').onclick = () => {
        if (confirm('Deseja sair da conta?')) { db.logout(); location.reload(); }
    };

    document.getElementById('btn-add-email').onclick = async () => {
        const email = document.getElementById('new-auth-email').value;
        if (email && await db.addAuthorizedEmail(email)) {
            document.getElementById('new-auth-email').value = '';
            await renderAuthorizedList();
        }
    };

    // ── BACKUP COMPLETO DO SISTEMA ──
    const btnBackup = document.getElementById('btn-backup-completo');
    if (btnBackup) {
        btnBackup.onclick = async () => {
            const statusEl = document.getElementById('backup-status');
            const oldHtml = btnBackup.innerHTML;
            btnBackup.disabled = true;
            btnBackup.innerHTML = '<i data-lucide="loader" class="spin"></i> Baixando dados...';
            if (typeof lucide !== 'undefined') lucide.createIcons();
            if (statusEl) { statusEl.style.display = 'block'; statusEl.style.color = 'var(--text-secondary)'; statusEl.textContent = '⏳ Buscando todos os dados do banco...'; }

            try {
                const result = await db.fullBackup();

                const configs = result.configs || [];
                const txs = result.transactions || [];
                const families = configs.filter(c => c.key.startsWith('family_'));
                const users = configs.filter(c => c.key.startsWith('user_'));
                const activeTxs = txs.filter(t => !t.deleted);

                if (statusEl) statusEl.textContent = '⏳ Gerando arquivo...';

                const backup = {
                    _backup_info: {
                        app: 'Familia App - AL Soluções Web',
                        date: new Date().toISOString(),
                        version: '4.1 Pro',
                        total_configs: configs.length,
                        total_families: families.length,
                        total_users: users.length,
                        total_transactions: txs.length,
                        active_transactions: activeTxs.length,
                    },
                    configs: configs,
                    transactions: txs,
                };

                const json = JSON.stringify(backup, null, 2);
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                const dateStr = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
                a.href = url;
                a.download = `backup-familia-${dateStr}.json`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);

                if (statusEl) {
                    statusEl.style.color = 'var(--accent-green)';
                    statusEl.textContent = `✅ Backup concluído! ${families.length} famílias, ${users.length} usuários, ${activeTxs.length} transações ativas salvas.`;
                }
                btnBackup.innerHTML = '<i data-lucide="check-circle"></i> Backup Concluído!';
                if (typeof lucide !== 'undefined') lucide.createIcons();
                setTimeout(() => { btnBackup.innerHTML = oldHtml; btnBackup.disabled = false; if (typeof lucide !== 'undefined') lucide.createIcons(); }, 4000);
            } catch (err) {
                console.error('Erro no backup:', err);
                if (statusEl) { statusEl.style.display = 'block'; statusEl.style.color = '#f43f5e'; statusEl.textContent = '❌ Erro: ' + err.message; }
                btnBackup.innerHTML = oldHtml;
                btnBackup.disabled = false;
                if (typeof lucide !== 'undefined') lucide.createIcons();
            }
        };
    }

    document.getElementById('btn-save-goal').onclick = async () => {
        const goal = document.getElementById('master-monthly-goal').value;
        const btn = document.getElementById('btn-save-goal');
        const oldHtml = btn.innerHTML;
        btn.innerHTML = '<i data-lucide="loader" class="spin"></i>';
        
        if (await db.updateMonthlyGoal(goal)) {
            await renderDashboard(); // Atualiza a meta na tela inicial
            btn.innerHTML = '<i data-lucide="check"></i>';
            setTimeout(() => { btn.innerHTML = oldHtml; lucide.createIcons(); }, 2000);
        } else {
            btn.innerHTML = '<i data-lucide="x"></i>';
            setTimeout(() => { btn.innerHTML = oldHtml; lucide.createIcons(); }, 2000);
        }
    };

    // Salvar WhatsApp de contato
    const btnSaveWa = document.getElementById('btn-save-whatsapp');
    if (btnSaveWa) {
        btnSaveWa.onclick = async () => {
            const num = (document.getElementById('master-whatsapp-number').value || '').replace(/\D/g, '');
            const oldHtml = btnSaveWa.innerHTML;
            btnSaveWa.innerHTML = '<i data-lucide="loader" class="spin"></i>';
            lucide.createIcons();
            try {
                const master = await db.getMaster();
                master.whatsappContact = num;
                await db.saveMaster(master);
                btnSaveWa.innerHTML = '<i data-lucide="check"></i>';
                const status = document.getElementById('master-whatsapp-status');
                if (status) { status.style.display = 'block'; setTimeout(() => { status.style.display = 'none'; }, 3000); }
            } catch(e) {
                btnSaveWa.innerHTML = '<i data-lucide="x"></i>';
            }
            setTimeout(() => { btnSaveWa.innerHTML = oldHtml; lucide.createIcons(); }, 2000);
        };
    }

    const btnSaveWeekly = document.getElementById('btn-save-weekly-savings-goal');
    if (btnSaveWeekly) {
        btnSaveWeekly.onclick = async () => {
            const goal = document.getElementById('master-weekly-savings-goal').value;
            const oldHtml = btnSaveWeekly.innerHTML;
            btnSaveWeekly.innerHTML = '<i data-lucide="loader" class="spin"></i>';
            
            if (await db.updateWeeklySavingsGoal(goal)) {
                await renderDashboard();
                btnSaveWeekly.innerHTML = '<i data-lucide="check"></i>';
                setTimeout(() => { btnSaveWeekly.innerHTML = oldHtml; lucide.createIcons(); }, 2000);
            } else {
                btnSaveWeekly.innerHTML = '<i data-lucide="x"></i>';
                setTimeout(() => { btnSaveWeekly.innerHTML = oldHtml; lucide.createIcons(); }, 2000);
            }
        };
    }

    const btnUpdateLicense = document.getElementById('btn-update-license');
    const btnExtend30Days = document.getElementById('btn-extend-30days');
    const btnExtend60Days = document.getElementById('btn-extend-60days');
    const btnExtend90Days = document.getElementById('btn-extend-90days');
    const btnClearLocal = document.getElementById('btn-clear-local-license');

    // Helper: extend license by N days from current expiry
    async function extendLicenseByDays(days, btnEl) {
        const inp = document.getElementById('master-license-expires');
        if (!inp) return alert('Campo de data não encontrado');
        let isoDate = parseDateInput(inp.value) || new Date().toISOString().split('T')[0];
        const baseDate = new Date(isoDate);
        baseDate.setDate(baseDate.getDate() + days);
        const newExpires = baseDate.toISOString().split('T')[0];
        inp.value = formatDateForInput(newExpires);
        const datePicker = document.getElementById('master-license-date-picker');
        if (datePicker) datePicker.value = newExpires;

        const oldHtml = btnEl.innerHTML;
        btnEl.innerHTML = '<i data-lucide="loader" class="spin"></i>';
        lucide.createIcons();
        try {
            const success = await db.updateCurrentFamilyLicense(newExpires);
            if (success) {
                localStorage.removeItem('local_license_expires');
                alert(`Licença renovada por +${days} dias até ` + formatDateBR(newExpires));
                await updateAppFlow();
            } else {
                alert('Não foi possível renovar a licença. Tente novamente.');
            }
        } catch (error) {
            alert('Erro ao renovar a licença: ' + error.message);
        } finally {
            btnEl.innerHTML = oldHtml;
            lucide.createIcons();
        }
    }

    if (btnUpdateLicense) {
        btnUpdateLicense.onclick = async () => {
            const inp = document.getElementById('master-license-expires');
            if (!inp) return alert('Campo de data não encontrado');
            const rawValue = inp.value;
            if (!rawValue) return alert('Selecione uma data de expiração');
            const d = parseDateInput(rawValue);
            if (!d) return alert('Data inválida. Use DD/MM/AAAA.');

            const oldHtml = btnUpdateLicense.innerHTML;
            btnUpdateLicense.innerHTML = '<i data-lucide="loader" class="spin"></i>';

            try {
                const success = await db.updateCurrentFamilyLicense(d);
                if (success) {
                    localStorage.removeItem('local_license_expires');
                    alert('Licença atualizada com sucesso para ' + formatDateBR(d));
                    await updateAppFlow();
                } else {
                    alert('Não foi possível atualizar a licença. Tente novamente.');
                }
            } catch (error) {
                alert('Erro ao atualizar a licença: ' + error.message);
            } finally {
                btnUpdateLicense.innerHTML = oldHtml;
                lucide.createIcons();
            }
        };
    }

    if (btnExtend30Days) btnExtend30Days.onclick = () => extendLicenseByDays(30, btnExtend30Days);
    if (btnExtend60Days) btnExtend60Days.onclick = () => extendLicenseByDays(60, btnExtend60Days);
    if (btnExtend90Days) btnExtend90Days.onclick = () => extendLicenseByDays(90, btnExtend90Days);

    if (btnClearLocal) {
        btnClearLocal.onclick = () => {
            localStorage.removeItem('local_license_expires');
            const licenseInput = document.getElementById('master-license-expires');
            if (licenseInput) {
                licenseInput.value = '';
            }
            alert('Override local removido. A licença agora segue a data do servidor.');
        };
    }

    lucide.createIcons();


    async function renderAuthorizedList() {
        const master = await db.getMaster();
        document.getElementById('auth-email-list').innerHTML =
            master.authorizedEmails.map(e => `<li>${e}</li>`).join('');
    }

    async function renderSuperadminPanel() {
        const familyListContainer = document.getElementById('sa-family-table-body');
        if (!familyListContainer) return;

        // Carregar número do WhatsApp de suporte global
        const supportWaInput = document.getElementById('sa-support-whatsapp');
        if (supportWaInput) {
            try {
                const supportPhone = await db.getGlobalSupportWhatsApp();
                supportWaInput.value = supportPhone || '';
            } catch (e) {
                console.error('Erro ao buscar whatsapp de suporte global:', e);
            }
        }

        // ── BACKUP COMPLETO (handler ligado aqui para pegar o botão correto do superadmin) ──
        const btnBackupSa = document.getElementById('btn-backup-sa');
        if (btnBackupSa && !btnBackupSa._backupWired) {
            btnBackupSa._backupWired = true;
            btnBackupSa.addEventListener('click', async () => {
                const statusEl  = document.getElementById('backup-status-sa');
                const barWrap   = document.getElementById('backup-progress-bar-wrap');
                const bar       = document.getElementById('backup-progress-bar');
                const oldHtml   = btnBackupSa.innerHTML;

                const setProgress = (pct, msg, color) => {
                    if (bar)     { bar.style.width = pct + '%'; }
                    if (barWrap) { barWrap.style.display = 'block'; }
                    if (statusEl){ statusEl.style.display = 'block'; statusEl.style.color = color || 'var(--text-secondary)'; statusEl.textContent = msg; }
                };

                btnBackupSa.disabled = true;
                btnBackupSa.innerHTML = '<i data-lucide="loader" class="spin"></i> Iniciando...';
                if (typeof lucide !== 'undefined') lucide.createIcons();
                setProgress(5, '⏳ Buscando famílias e usuários...', 'var(--text-secondary)');

                try {
                    // 1. Famílias e usuários
                    const [allFamilies, allUsers] = await Promise.all([
                        db.getAllFamilies(),
                        db.getAllUsers()
                    ]);
                    setProgress(30, `⏳ ${allFamilies.length} famílias encontradas. Buscando transações...`, 'var(--text-secondary)');
                    btnBackupSa.innerHTML = '<i data-lucide="loader" class="spin"></i> Buscando transações...';
                    if (typeof lucide !== 'undefined') lucide.createIcons();

                    // 2. Transações — usa fullBackup, que traz TUDO do banco numa chamada só.
                    // O método antigo (família por família) deixava de fora famílias que
                    // têm lançamentos mas não estão na lista, e escondia os erros.
                    setProgress(40, '⏳ Buscando todos os lançamentos...', 'var(--text-secondary)');
                    let finalTxs = [];
                    let configsRaw = [];
                    try {
                        const full = await db.fullBackup();
                        configsRaw = full.configs || [];
                        finalTxs = full.transactions || [];
                    } catch (errFull) {
                        // Só cai no método antigo se o fullBackup falhar — e agora AVISA.
                        console.warn('fullBackup falhou, usando busca por família:', errFull);
                        setProgress(45, '⚠️ Busca completa falhou, tentando por família...', 'var(--accent-orange)');
                        const allTransactions = [];
                        const emails = new Set();
                        allFamilies.forEach(f => {
                            if (f.adminEmail) emails.add(f.adminEmail);
                            (f.authorizedEmails || []).forEach(e => emails.add(e));
                        });
                        allUsers.forEach(u => { if (u.email) emails.add(u.email); });
                        const emailList = [...emails];
                        for (let i = 0; i < emailList.length; i++) {
                            const pct = 45 + Math.round((i / Math.max(1, emailList.length)) * 40);
                            setProgress(pct, `⏳ Buscando transações (${i+1}/${emailList.length})...`, 'var(--text-secondary)');
                            try {
                                const txs = await callApi('getTransactions', { family_email: emailList[i] });
                                if (txs && txs.length) txs.forEach(t => allTransactions.push(t));
                            } catch(e) { console.warn('família sem transação:', emailList[i], e); }
                        }
                        const txMap = {};
                        allTransactions.forEach(t => { txMap[t.id] = t; });
                        finalTxs = Object.values(txMap);
                    }

                    const activeTxs = finalTxs.filter(t => !t.deleted);

                    if (!finalTxs.length) {
                        throw new Error('Nenhum lançamento foi encontrado. O backup NÃO foi gerado — tente novamente.');
                    }

                    setProgress(90, '⏳ Gerando arquivo...', 'var(--text-secondary)');
                    btnBackupSa.innerHTML = '<i data-lucide="loader" class="spin"></i> Gerando arquivo...';
                    if (typeof lucide !== 'undefined') lucide.createIcons();

                    // 3. Montar backup
                    const backup = {
                        _backup_info: {
                            app: 'Familia App - AL Soluções Web',
                            date: new Date().toISOString(),
                            version: '4.1 Pro',
                            total_families: allFamilies.length,
                            total_users: allUsers.length,
                            total_transactions: finalTxs.length,
                            active_transactions: activeTxs.length,
                            total_configs: configsRaw.length,
                        },
                        families: allFamilies,
                        users: allUsers,
                        configs: configsRaw,
                        transactions: finalTxs,
                    };

                    // 4. Download
                    const json = JSON.stringify(backup, null, 2);
                    const blob = new Blob([json], { type: 'application/json' });
                    const url  = URL.createObjectURL(blob);
                    const a    = document.createElement('a');
                    const dateStr = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
                    a.href = url;
                    a.download = `backup-familia-${dateStr}.json`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);

                    setProgress(100, `✅ Backup concluído! ${allFamilies.length} famílias · ${allUsers.length} usuários · ${activeTxs.length} transações ativas`, 'var(--accent-green)');
                    btnBackupSa.innerHTML = '<i data-lucide="check-circle"></i> Backup Concluído!';
                    if (typeof lucide !== 'undefined') lucide.createIcons();
                    setTimeout(() => {
                        btnBackupSa.innerHTML = oldHtml;
                        btnBackupSa.disabled = false;
                        if (barWrap) barWrap.style.display = 'none';
                        if (bar) bar.style.width = '0%';
                        if (typeof lucide !== 'undefined') lucide.createIcons();
                    }, 5000);
                } catch(err) {
                    console.error('Backup erro:', err);
                    setProgress(0, '❌ Erro: ' + err.message, '#f43f5e');
                    if (barWrap) barWrap.style.display = 'none';
                    btnBackupSa.innerHTML = oldHtml;
                    btnBackupSa.disabled = false;
                    if (typeof lucide !== 'undefined') lucide.createIcons();
                }
            });
        }

        // ── RESTAURAR BACKUP ──
        const inputRestoreFile = document.getElementById('input-restore-file');
        if (inputRestoreFile && !inputRestoreFile._restoreWired) {
            inputRestoreFile._restoreWired = true;
            inputRestoreFile.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                inputRestoreFile.value = '';

                const statusEl = document.getElementById('backup-status-sa');
                const barWrap  = document.getElementById('backup-progress-bar-wrap');
                const bar      = document.getElementById('backup-progress-bar');
                const setProgress = (pct, msg, color) => {
                    if (bar)     { bar.style.width = pct + '%'; }
                    if (barWrap) { barWrap.style.display = 'block'; }
                    if (statusEl){ statusEl.style.display = 'block'; statusEl.style.color = color || 'var(--text-secondary)'; statusEl.textContent = msg; }
                };

                const confirmed = confirm(`⚠️ ATENÇÃO\n\nVocê está prestes a restaurar um backup.\n\nOs dados existentes serão SUBSTITUÍDOS pelos dados do arquivo:\n"${file.name}"\n\nDeseja continuar?`);
                if (!confirmed) return;

                setProgress(10, '⏳ Lendo arquivo de backup...', 'var(--text-secondary)');
                try {
                    const text = await file.text();
                    const backup = JSON.parse(text);

                    if (!backup.families && !backup.users && !backup.transactions && !backup.configs) {
                        throw new Error('Arquivo inválido — não é um backup do sistema Família.');
                    }

                    const numFamilies = backup.configs ? backup.configs.filter(c => c.key.startsWith('family_')).length : (backup.families || []).length;
                    const numUsers = backup.configs ? backup.configs.filter(c => c.key.startsWith('user_')).length : (backup.users || []).length;

                    setProgress(30, `⏳ Restaurando ${numFamilies} famílias, ${numUsers} usuários...`, 'var(--text-secondary)');

                    const result = await db.restoreBackup({
                        configs: backup.configs || [],
                        families: backup.families || [],
                        users: backup.users || [],
                        transactions: backup.transactions || []
                    });

                    setProgress(100,
                        `✅ Restauração concluída! ${result.restored.families} famílias · ${result.restored.users} usuários · ${result.restored.transactions} transações restauradas.`,
                        'var(--accent-green)'
                    );
                    setTimeout(() => {
                        if (barWrap) barWrap.style.display = 'none';
                        if (bar) bar.style.width = '0%';
                        // Recarregar dados
                        location.reload();
                    }, 4000);
                } catch(err) {
                    console.error('Restore erro:', err);
                    setProgress(0, '❌ Erro: ' + err.message, '#f43f5e');
                    if (barWrap) setTimeout(() => { barWrap.style.display = 'none'; bar.style.width = '0%'; }, 5000);
                }
            });
        }


        let families = [];
        let users = [];
        try {
            [families, users] = await Promise.all([
                db.getAllFamilies(),
                db.getAllUsers()
            ]);
        } catch (e) {
            console.error(e);
            familyListContainer.innerHTML = `<tr><td colspan="5" style="padding: 1rem; color: var(--accent-red); font-size: 0.85rem; text-align:center;">Erro ao carregar: ${e.message}</td></tr>`;
            return;
        }

        const today = new Date().toISOString().split('T')[0];

        const renderList = (filterText = '') => {
            const query = filterText.toLowerCase().trim();
            const filtered = families.filter(f => 
                (f.name && f.name.toLowerCase().includes(query)) ||
                (f.adminEmail && f.adminEmail.toLowerCase().includes(query)) ||
                (f.familyId && f.familyId.toLowerCase().includes(query))
            );

            // Update metrics
            const total = families.length;
            const active = families.filter(f => f.status === 'active' && (!f.expiresAt || f.expiresAt >= today)).length;
            const blockedOrExpired = families.filter(f => f.status === 'blocked' || (f.expiresAt && f.expiresAt < today)).length;

            document.getElementById('metric-total-families').textContent = total;
            document.getElementById('metric-active-licenses').textContent = active;
            document.getElementById('metric-blocked-licenses').textContent = blockedOrExpired;

            if (filtered.length === 0) {
                familyListContainer.innerHTML = `<tr><td colspan="5" style="padding: 1rem; text-align: center; color: var(--text-secondary); font-size: 0.85rem;">Nenhuma família encontrada</td></tr>`;
                return;
            }

            familyListContainer.innerHTML = filtered.map(f => {
                const isBlocked = f.status === 'blocked';
                const isExpired = f.expiresAt && f.expiresAt < today;
                let statusBadge = `<span class="badge badge-success" style="font-size: 0.65rem; padding: 0.15rem 0.4rem; border-radius: 4px; background: rgba(74,222,128,0.15); color: #4ade80; border: 1px solid rgba(74,222,128,0.3);">Ativo</span>`;
                if (isBlocked) {
                    statusBadge = `<span class="badge badge-danger" style="font-size: 0.65rem; padding: 0.15rem 0.4rem; border-radius: 4px; background: rgba(244,63,94,0.15); color: #f43f5e; border: 1px solid rgba(244,63,94,0.3);">Bloqueado</span>`;
                } else if (isExpired) {
                    statusBadge = `<span class="badge badge-warning" style="font-size: 0.65rem; padding: 0.15rem 0.4rem; border-radius: 4px; background: rgba(251,191,36,0.15); color: #fbbf24; border: 1px solid rgba(251,191,36,0.3);">Expirado</span>`;
                }

                const familyUsers = users.filter(u => u.familyId === f.familyId);
                const registeredEmails = new Set(familyUsers.map(u => u.email.toLowerCase()));
                const pendingEmails = (f.authorizedEmails || []).filter(email => !registeredEmails.has(email.toLowerCase()));

                // Calcular dias restantes de licença
                let daysLeft = Infinity;
                if (f.expiresAt) {
                    const msLeft = new Date(f.expiresAt).getTime() - new Date(today).getTime();
                    daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));
                }
                let daysLeftBadge = '';
                if (!isBlocked && f.expiresAt) {
                    if (daysLeft <= 0) {
                        daysLeftBadge = `<span style="font-size:0.68rem; font-weight:700; padding:2px 7px; border-radius:99px; background:rgba(244,63,94,0.15); color:#f43f5e; border:1px solid rgba(244,63,94,0.3);">⚠ Expirado</span>`;
                    } else if (daysLeft <= 5) {
                        daysLeftBadge = `<span style="font-size:0.68rem; font-weight:700; padding:2px 7px; border-radius:99px; background:rgba(244,63,94,0.15); color:#f43f5e; border:1px solid rgba(244,63,94,0.3);">⚠ ${daysLeft}d restante${daysLeft === 1 ? '' : 's'}</span>`;
                    } else if (daysLeft <= 15) {
                        daysLeftBadge = `<span style="font-size:0.68rem; font-weight:700; padding:2px 7px; border-radius:99px; background:rgba(251,191,36,0.15); color:#fbbf24; border:1px solid rgba(251,191,36,0.3);">⏳ ${daysLeft}d restantes</span>`;
                    } else {
                        daysLeftBadge = `<span style="font-size:0.68rem; font-weight:600; padding:2px 7px; border-radius:99px; background:rgba(74,222,128,0.1); color:#4ade80; border:1px solid rgba(74,222,128,0.2);">✓ ${daysLeft}d</span>`;
                    }
                }

                return `
                <tr>
                    <!-- Cliente -->
                    <td>
                        <strong style="color: #fff; font-size: 0.95rem; display: block;">${f.name || 'Sem nome'}</strong>
                        <span style="display: block; font-size: 0.75rem; color: var(--text-secondary);">${f.adminEmail || f.familyId}</span>
                        ${f.whatsapp ? `<span style="font-size:0.7rem; color:var(--text-muted);"><i data-lucide="phone" style="width:10px;height:10px;margin-right:2px;"></i>${f.whatsapp}</span>` : ''}
                    </td>

                    <!-- Status / Contrato -->
                    <td>
                        <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">
                            ${statusBadge}
                            ${(() => {
                                const directLink = `${window.location.origin}${window.location.pathname}?contrato=${encodeURIComponent(f.familyId)}`;
                                if (f.contractSigned) {
                                    const signDate = f.contractSignedAt ? formatDateBR(f.contractSignedAt.split('T')[0]) : 'N/A';
                                    return `<button class="sa-btn-view-contract text-btn" data-family-id="${f.familyId}" style="color: var(--accent-blue); padding: 0; background: none; border: none; cursor: pointer; font-size: 0.65rem; font-weight: bold; text-decoration: underline;" title="Assinado por ${f.contractName} (CPF: ${f.contractCpf}) em ${signDate}">[Ver Contrato]</button>`;
                                } else {
                                    return `<button class="sa-btn-copy-link text-btn" data-link="${directLink}" style="color: #38bdf8; border: 1px solid rgba(56,189,248,0.2); border-radius: 4px; padding: 2px 4px; background: rgba(56,189,248,0.05); cursor: pointer; font-size: 0.65rem; display: inline-flex; align-items: center; gap: 2px;" title="Copiar link direto para assinatura no WhatsApp">
                                        <i data-lucide="copy" style="width: 10px; height: 10px;"></i> Sem Contrato
                                    </button>`;
                                }
                            })()}
                        </div>
                    </td>

                    <!-- Financeiro / Revenda -->
                    <td>
                        <div style="display:flex; flex-direction:column; gap:4px; font-size:0.75rem;">
                            <span style="color: #fff; font-weight:600;">${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(f.contractValue !== undefined ? Number(f.contractValue) : 19.90)}</span>
                            <span style="color: var(--text-secondary); font-size: 0.7rem;">Vencimento: ${f.dueDate ? `Dia ${f.dueDate}` : 'Não def.'}</span>
                            <div>
                                ${f.isResold 
                                    ? `<span style="font-size:0.65rem; padding:1px 5px; border-radius:4px; background:rgba(168,85,247,0.15); color:#c084fc; border:1px solid rgba(168,85,247,0.3); display:inline-block; margin-bottom:2px;" title="Revenda: ${f.resellerName || 'Sem nome'}">Revenda: ${f.resellerName || 'N/A'}</span>
                                       <span style="font-size:0.65rem; display:block; color:#f472b6;">Custo Revenda: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(f.resellerFee !== undefined ? Number(f.resellerFee) : 0)}</span>`
                                    : `<span style="font-size:0.65rem; padding:1px 5px; border-radius:4px; background:rgba(148,163,184,0.1); color:#94a3b8; border:1px solid rgba(148,163,184,0.2);">Direto</span>`
                                }
                            </div>
                        </div>
                    </td>

                    <!-- Licença -->
                    <td>
                        <div style="display:flex; flex-direction:column; gap:4px; font-size:0.75rem;">
                            <span style="color: ${daysLeft <= 5 ? '#f43f5e' : daysLeft <= 15 ? '#fbbf24' : '#e2e8f0'}; font-weight:600;">${f.expiresAt ? formatDateBR(f.expiresAt) : 'N/A'}</span>
                            ${daysLeftBadge}
                        </div>
                    </td>

                    <!-- Membros / Acessos -->
                    <td>
                        <div style="display:flex; flex-direction:column; gap:4px; min-width:180px;">
                            <div style="display:flex; justify-content:space-between; align-items:center;">
                                <span style="font-size:0.65rem; color:var(--text-muted); font-weight:600; text-transform:uppercase;">${familyUsers.length + pendingEmails.length} Acessos</span>
                                <button class="sa-btn-add-member text-btn" data-family-id="${f.familyId}" style="font-size:0.65rem; color:var(--accent-blue); padding:0; background:none; border:none; cursor:pointer; display:flex; align-items:center; gap:2px;"><i data-lucide="plus" style="width:12px;height:12px;"></i>Add</button>
                            </div>
                            <div style="display:flex; flex-direction:column; gap:4px; max-height:85px; overflow-y:auto; padding-right:4px;">
                            ${
                                familyUsers.map(u => {
                                    const uBlocked = u.status === 'blocked';
                                    return `
                                    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.03); border-radius:4px; padding:3px 4px; border:1px solid rgba(255,255,255,0.02);">
                                        <div style="display:flex; flex-direction:column; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100px;">
                                            <span style="font-size:0.65rem; color:#fff;" title="${u.name || 'Sem nome'}">${u.name || 'Sem nome'}</span>
                                            <span style="font-size:0.6rem; color:var(--text-secondary);" title="${u.email}">${u.email}</span>
                                        </div>
                                        <div style="display:flex; gap:2px;">
                                            <button class="sa-member-btn-password text-btn" data-email="${u.email}" style="font-size:0.6rem; color:#38bdf8; background:none; border:none; padding:2px; cursor:pointer;" title="Alterar Senha"><i data-lucide="key" style="width:12px;height:12px;"></i></button>
                                            <button class="sa-member-btn-toggle text-btn" data-email="${u.email}" data-status="${u.status || 'active'}" style="font-size:0.6rem; color:${uBlocked ? '#4ade80' : '#f43f5e'}; background:none; border:none; padding:2px; cursor:pointer;" title="${uBlocked ? 'Desbloquear' : 'Bloquear'}"><i data-lucide="${uBlocked ? 'unlock' : 'lock'}" style="width:12px;height:12px;"></i></button>
                                            <button class="sa-member-btn-delete text-btn" data-email="${u.email}" data-family-id="${f.familyId}" style="font-size:0.6rem; color:#f43f5e; background:none; border:none; padding:2px; cursor:pointer;" title="Excluir"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>
                                        </div>
                                    </div>
                                    `;
                                }).join('')
                            }
                            ${
                                pendingEmails.map(email => `
                                    <div style="display:flex; justify-content:space-between; align-items:center; background:rgba(255,255,255,0.03); border-radius:4px; padding:3px 4px; border:1px solid rgba(255,255,255,0.02);">
                                        <span style="font-size:0.6rem; color:var(--text-muted); font-style:italic; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:130px;" title="${email}">${email} (Pend.)</span>
                                        <button class="sa-pending-btn-delete text-btn" data-email="${email}" data-family-id="${f.familyId}" style="font-size:0.6rem; color:#f43f5e; background:none; border:none; padding:2px; cursor:pointer;" title="Excluir Convite"><i data-lucide="trash-2" style="width:12px;height:12px;"></i></button>
                                    </div>
                                `).join('')
                            }
                            </div>
                        </div>
                    </td>

                    <!-- Ações -->
                    <td>
                        <div class="master-actions-col">
                            <div style="display:flex; align-items:center; background:rgba(0,0,0,0.3); border:1px solid var(--border-glass); border-radius:6px; overflow:hidden;">
                                <input type="number" class="sa-days-input" placeholder="Dias" min="1" step="1" value="30" style="width:36px; background:transparent; border:none; color:#fff; font-size:0.75rem; text-align:center; padding:2px;">
                                <button class="sa-btn-extend text-btn" data-family-id="${f.familyId}" data-expires-at="${f.expiresAt || today}" style="background:rgba(56,189,248,0.1); color:#38bdf8; font-size:0.75rem; font-weight:700; border:none; cursor:pointer; padding:2px 6px;" title="Renovar + dias">+d</button>
                            </div>
                            <div style="display:flex; align-items:center; background:rgba(0,0,0,0.3); border:1px solid var(--border-glass); border-radius:6px; overflow:hidden;">
                                <input type="date" class="sa-date-input" style="background:transparent; border:none; color:#94a3b8; font-size:0.7rem; cursor:pointer; width:100px; padding:2px;" title="Definir data exata" value="${f.expiresAt || ''}">
                                <button class="sa-btn-set-date text-btn" data-family-id="${f.familyId}" style="background:rgba(74,222,128,0.1); color:#4ade80; font-size:0.75rem; font-weight:700; border:none; cursor:pointer; padding:2px 6px;" title="Salvar data exata">✓</button>
                            </div>
                            
                            <div style="width: 100%; height: 2px;"></div> <!-- Quebra visual -->

                            <button class="master-action-btn success sa-btn-edit" data-family-id="${f.familyId}" title="Editar Informações do Cliente" style="background:rgba(56,189,248,0.15); color:#38bdf8; border: 1px solid rgba(56,189,248,0.3);">
                                <i data-lucide="edit-3" style="width:14px;height:14px;"></i>
                            </button>
                            <button class="master-action-btn ${isBlocked ? 'success' : 'danger'} sa-btn-toggle-status" data-family-id="${f.familyId}" data-status="${f.status || 'active'}" title="${isBlocked ? 'Desbloquear Cliente' : 'Bloquear Cliente'}">
                                <i data-lucide="${isBlocked ? 'unlock' : 'lock'}" style="width:14px;height:14px;"></i>
                            </button>
                            ${f.whatsapp ? `<button class="master-action-btn success sa-btn-notify" data-family-id="${f.familyId}" data-whatsapp="${f.whatsapp}" data-name="${f.name || ''}" data-days="${daysLeft}" title="Notificar Vencimento no WhatsApp"><i data-lucide="message-circle" style="width:14px;height:14px;"></i></button>` : ''}
                            <button class="master-action-btn danger sa-btn-delete" data-family-id="${f.familyId}" title="Excluir Cliente Permanentemente">
                                <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
                            </button>
                        </div>
                    </td>
                </tr>
                `;
            }).join('');

            // Wire up actions
            familyListContainer.querySelectorAll('.sa-btn-extend').forEach(btn => {
                btn.onclick = async () => {
                    const familyId = btn.getAttribute('data-family-id');
                    const currentExpires = btn.getAttribute('data-expires-at');
                    const daysInput = btn.previousElementSibling;
                    const days = parseInt(daysInput.value) || 30;

                    const baseDate = new Date(currentExpires >= today ? currentExpires : today);
                    baseDate.setDate(baseDate.getDate() + days);
                    const newExpires = baseDate.toISOString().split('T')[0];

                    const success = await db.updateFamilyLicense(familyId, 'active', newExpires);
                    if (success) {
                        alert(`Licença renovada +${days} dias até ` + formatDateBR(newExpires));
                        await renderSuperadminPanel();
                    } else {
                        alert('Erro ao renovar licença.');
                    }
                };
            });

            // Handler: definir data exata de expiração
            familyListContainer.querySelectorAll('.sa-btn-set-date').forEach(btn => {
                btn.onclick = async () => {
                    const familyId = btn.getAttribute('data-family-id');
                    const dateInput = btn.previousElementSibling;
                    const newExpires = dateInput && dateInput.value;
                    if (!newExpires) return alert('Selecione uma data no calendário.');
                    if (confirm(`Definir expiração para ${formatDateBR(newExpires)} para esta família?`)) {
                        const success = await db.updateFamilyLicense(familyId, 'active', newExpires);
                        if (success) {
                            alert('Data de expiração definida para ' + formatDateBR(newExpires));
                            await renderSuperadminPanel();
                        } else {
                            alert('Erro ao atualizar data.');
                        }
                    }
                };
            });

            familyListContainer.querySelectorAll('.sa-btn-toggle-status').forEach(btn => {
                btn.onclick = async () => {
                    const familyId = btn.getAttribute('data-family-id');
                    const currentStatus = btn.getAttribute('data-status');
                    const newStatus = currentStatus === 'blocked' ? 'active' : 'blocked';

                    if (confirm(`Tem certeza que deseja ${newStatus === 'blocked' ? 'BLOQUEAR' : 'DESBLOQUEAR'} esta família?`)) {
                        const success = await db.updateFamilyLicense(familyId, newStatus, null);
                        if (success) {
                            await renderSuperadminPanel();
                        } else {
                            alert('Erro ao atualizar status.');
                        }
                    }
                };
            });

            familyListContainer.querySelectorAll('.sa-btn-delete').forEach(btn => {
                btn.onclick = async () => {
                    const familyId = btn.getAttribute('data-family-id');
                    if (confirm(`⚠️ ATENÇÃO!\nTem certeza que deseja EXCLUIR DEFINITIVAMENTE a família ${familyId}?\n\nIsso apagará o acesso deles e suas configurações.`)) {
                        const success = await db.deleteFamily(familyId);
                        if (success) {
                            await renderSuperadminPanel();
                        } else {
                            alert('Erro ao excluir família.');
                        }
                    }
                };
            });

            // Member actions
            familyListContainer.querySelectorAll('.sa-member-btn-password').forEach(btn => {
                btn.onclick = async () => {
                    const email = btn.getAttribute('data-email');
                    const newPass = prompt(`Digite a nova senha para o membro:\n${email}`);
                    if (newPass && newPass.length >= 6) {
                        const success = await db.updateUserPassword(email, newPass);
                        if (success) {
                            alert('Senha alterada com sucesso!');
                        } else {
                            alert('Erro ao alterar a senha.');
                        }
                    } else if (newPass) {
                        alert('A senha deve ter pelo menos 6 caracteres.');
                    }
                };
            });

            familyListContainer.querySelectorAll('.sa-member-btn-toggle').forEach(btn => {
                btn.onclick = async () => {
                    const email = btn.getAttribute('data-email');
                    const currentStatus = btn.getAttribute('data-status');
                    const newStatus = currentStatus === 'blocked' ? 'active' : 'blocked';
                    if (confirm(`Tem certeza que deseja ${newStatus === 'blocked' ? 'BLOQUEAR' : 'DESBLOQUEAR'} este membro?`)) {
                        const success = await db.updateUserStatus(email, newStatus);
                        if (success) {
                            alert('Status do membro atualizado.');
                            await renderSuperadminPanel();
                        } else {
                            alert('Erro ao atualizar status.');
                        }
                    }
                };
            });

            familyListContainer.querySelectorAll('.sa-member-btn-delete, .sa-pending-btn-delete').forEach(btn => {
                btn.onclick = async () => {
                    const email = btn.getAttribute('data-email');
                    const familyId = btn.getAttribute('data-family-id');
                    if (confirm(`Tem certeza que deseja remover o acesso/convite do e-mail ${email} na família ${familyId}?`)) {
                        const success = await db.removeAuthorizedEmailFromFamily(familyId, email);
                        if (success) {
                            alert('E-mail removido da família com sucesso.');
                            await renderSuperadminPanel();
                        } else {
                            alert('Erro ao remover e-mail.');
                        }
                    }
                };
            });

            familyListContainer.querySelectorAll('.sa-btn-add-member').forEach(btn => {
                btn.onclick = async () => {
                    const familyId = btn.getAttribute('data-family-id');
                    const email = prompt(`Digite o e-mail que deseja autorizar para a família ${familyId}:`);
                    if (email && email.trim()) {
                        const success = await db.addAuthorizedEmailToFamily(familyId, email);
                        if (success) {
                            alert('E-mail autorizado com sucesso!');
                            await renderSuperadminPanel();
                        } else {
                            alert('Erro ao autorizar e-mail.');
                        }
                    }
                };
            });

            // Notificar via WhatsApp
            familyListContainer.querySelectorAll('.sa-btn-notify').forEach(btn => {
                btn.onclick = () => {
                    const whatsapp = btn.getAttribute('data-whatsapp');
                    const name = btn.getAttribute('data-name') || 'Cliente';
                    const days = parseInt(btn.getAttribute('data-days'));
                    let msg;
                    if (days <= 0) {
                        msg = `Olá ${name}! ⚠️ Sua licença do Família Finance *já expirou*. Para continuar usando o sistema, entre em contato conosco para renovação. Agradecemos a preferência! 🙏`;
                    } else if (days <= 5) {
                        msg = `Olá ${name}! ⚠️ Atenção: sua licença do Família Finance vence em apenas *${days} dia${days === 1 ? '' : 's'}*. Renove agora para não perder o acesso! Entre em contato conosco. 📱`;
                    } else {
                        msg = `Olá ${name}! 📅 Sua licença do Família Finance vence em *${days} dias*. Caso queira renovar com antecedência, entre em contato conosco. Obrigado! 🙏`;
                    }
                    const encoded = encodeURIComponent(msg);
                    window.open(`https://wa.me/${whatsapp}?text=${encoded}`, '_blank');
                };
            });

            // Copiar link de assinatura do contrato
            familyListContainer.querySelectorAll('.sa-btn-copy-link').forEach(btn => {
                btn.onclick = (e) => {
                    const link = btn.getAttribute('data-link');
                    navigator.clipboard.writeText(link).then(() => {
                        alert('Link de assinatura do contrato copiado para a área de transferência! Envie para o cliente via WhatsApp.');
                    }).catch(err => {
                        alert('Erro ao copiar link: ' + err);
                    });
                };
            });

            // Visualizar contrato assinado no modal
            familyListContainer.querySelectorAll('.sa-btn-view-contract').forEach(btn => {
                btn.onclick = () => {
                    const familyId = btn.getAttribute('data-family-id');
                    const family = families.find(f => f.familyId === familyId);
                    if (family) {
                        _selectedContractFamily = family;
                        
                        const signedTextEl = document.getElementById('signed-contract-content');
                        if (signedTextEl) signedTextEl.innerText = family.contractText || '';

                        const nameEl = document.getElementById('vc-name');
                        const cpfEl = document.getElementById('vc-cpf');
                        const emailEl = document.getElementById('vc-email');
                        const dateEl = document.getElementById('vc-date');
                        const ipEl = document.getElementById('vc-ip');

                        if (nameEl) nameEl.textContent = family.contractName || '';
                        if (cpfEl) cpfEl.textContent = family.contractCpf || '';
                        if (emailEl) emailEl.textContent = family.adminEmail || family.familyId || '';
                        if (dateEl) {
                            dateEl.textContent = family.contractSignedAt 
                                ? new Date(family.contractSignedAt).toLocaleString('pt-BR') 
                                : 'N/A';
                        }
                        if (ipEl) ipEl.textContent = family.contractIp || '';

                        const modal = document.getElementById('modal-view-contract');
                        if (modal) modal.classList.add('active');
                    }
                };
            });

            familyListContainer.querySelectorAll('.sa-btn-edit').forEach(btn => {
                btn.onclick = () => {
                    const familyId = btn.getAttribute('data-family-id');
                    const family = families.find(f => f.familyId === familyId);
                    if (family) {
                        const idEl = document.getElementById('sa-edit-family-id');
                        const nameEl = document.getElementById('sa-edit-family-name');
                        const whatsappEl = document.getElementById('sa-edit-whatsapp');
                        const contractValEl = document.getElementById('sa-edit-contract-value');
                        const paymentDayEl = document.getElementById('sa-edit-payment-day');
                        const isResaleEl = document.getElementById('sa-edit-is-resale');
                        const resellerNameEl = document.getElementById('sa-edit-reseller-name');
                        const welcomeMsgEl = document.getElementById('sa-edit-welcome-msg');
                        const errEl = document.getElementById('sa-edit-error');

                        if (idEl) idEl.value = family.familyId || '';
                        if (nameEl) nameEl.value = family.name || '';
                        if (whatsappEl) whatsappEl.value = family.whatsapp || '';
                        if (contractValEl) contractValEl.value = family.contractValue !== undefined ? family.contractValue : 19.90;
                        if (paymentDayEl) paymentDayEl.value = family.dueDate !== undefined && family.dueDate !== null ? family.dueDate : '';
                        if (isResaleEl) {
                            isResaleEl.checked = !!family.isResold;
                            const resaleGroup = document.getElementById('sa-edit-reseller-fields-group');
                            if (resaleGroup) resaleGroup.style.display = family.isResold ? 'block' : 'none';
                        }
                        if (resellerNameEl) resellerNameEl.value = family.resellerName || '';
                        const resellerFeeEl = document.getElementById('sa-edit-reseller-fee');
                        if (resellerFeeEl) resellerFeeEl.value = family.resellerFee !== undefined ? family.resellerFee : 0;
                        if (welcomeMsgEl) welcomeMsgEl.value = family.welcomeMsg || '';
                        if (errEl) {
                            errEl.textContent = '';
                            errEl.classList.add('hidden');
                        }

                        const modal = document.getElementById('modal-edit-family');
                        if (modal) modal.classList.add('active');
                    }
                };
            });

            lucide.createIcons();
        };

        renderList();

        const searchInput = document.getElementById('sa-search-family');
        if (searchInput) {
            searchInput.oninput = (e) => renderList(e.target.value);
        }

        const btnResellerReport = document.getElementById('btn-sa-reseller-report');
        if (btnResellerReport) {
            btnResellerReport.onclick = () => {
                const reportContentEl = document.getElementById('reseller-report-content');
                if (!reportContentEl) return;

                // Group active/expired reseller families by reseller name
                const resellersMap = {};
                families.forEach(f => {
                    if (f.isResold) {
                        const name = (f.resellerName || 'Sem Nome').trim();
                        const key = name.toLowerCase();
                        if (!resellersMap[key]) {
                            resellersMap[key] = {
                                name: name,
                                clients: [],
                                totalFee: 0
                            };
                        }
                        resellersMap[key].clients.push(f);
                        resellersMap[key].totalFee += Number(f.resellerFee || 0);
                    }
                });

                const resellerList = Object.values(resellersMap).sort((a, b) => b.totalFee - a.totalFee);

                // ── Helper: generate and open print window for a subset of resellers ──
                const fmtCurrency = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

                const openPdfForResellers = (list) => {
                    const today = new Date().toLocaleDateString('pt-BR');
                    const grandTotal = list.reduce((acc, r) => acc + r.totalFee, 0);
                    const titleSuffix = list.length === 1 ? `Revenda: ${list[0].name}` : `Todas as Revendas (${list.length})`;
                    let rows = '';
                    list.forEach(r => {
                        rows += `<tr class="reseller-header-row"><td colspan="3" style="background:#1e3a5f;color:#60a5fa;font-weight:700;padding:8px 10px;font-size:13px;">&#128100; ${r.name}</td><td style="background:#1e3a5f;color:#34d399;font-weight:700;padding:8px 10px;text-align:right;font-size:13px;">Total: ${fmtCurrency(r.totalFee)}</td></tr>`;
                        r.clients.forEach(c => {
                            rows += `<tr><td>${c.name || 'Sem nome'}</td><td style="color:#6b7280;">${c.adminEmail || c.familyId}</td><td style="text-align:right;">${fmtCurrency(c.contractValue !== undefined ? Number(c.contractValue) : 19.90)}</td><td style="text-align:right;font-weight:600;color:#db2777;">${fmtCurrency(c.resellerFee !== undefined ? Number(c.resellerFee) : 0)}</td></tr>`;
                        });
                        rows += `<tr><td colspan="4" style="padding:4px 0;"></td></tr>`;
                    });
                    const printHtml = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Relatorio de Revendas - ${titleSuffix}</title><style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Segoe UI',Arial,sans-serif;color:#111;background:#fff;padding:30px;font-size:13px}h1{font-size:20px;color:#1e3a5f;margin-bottom:4px}.subtitle{color:#6b7280;font-size:12px;margin-bottom:24px}table{width:100%;border-collapse:collapse;margin-bottom:24px}th{background:#1e3a5f;color:#fff;padding:8px 10px;text-align:left;font-size:12px}th:last-child,td:last-child{text-align:right}th:nth-child(3),td:nth-child(3){text-align:right}td{padding:7px 10px;border-bottom:1px solid #e5e7eb}tr:nth-child(even) td{background:#f9fafb}.reseller-header-row td{border-bottom:none}.grand-total{text-align:right;font-size:14px;font-weight:700;color:#059669;margin-top:16px;padding:10px 0;border-top:2px solid #1e3a5f}.footer{margin-top:32px;color:#9ca3af;font-size:11px;border-top:1px solid #e5e7eb;padding-top:8px}@media print{body{padding:20px}@page{margin:1cm}}</style></head><body><h1>&#128202; Relatorio Financeiro de Revendas</h1><p class="subtitle">Gerado em ${today} &nbsp;|&nbsp; ${titleSuffix}</p><table><thead><tr><th>Cliente</th><th>E-mail</th><th style="text-align:right;">Mensalidade</th><th style="text-align:right;">Custo Revenda</th></tr></thead><tbody>${rows}</tbody></table><div class="grand-total">&#128176; TOTAL A PAGAR: ${fmtCurrency(grandTotal)}</div><div class="footer">Documento gerado automaticamente pelo sistema Familia.</div></body></html>`;
                    const pw = window.open('', '_blank', 'width=850,height=700');
                    if (pw) { pw.document.write(printHtml); pw.document.close(); pw.onload = () => { pw.focus(); pw.print(); }; }
                };

                if (resellerList.length === 0) {
                    reportContentEl.innerHTML = `<div style="text-align: center; padding: 2rem; color: var(--text-secondary);">Nenhum cliente com revenda cadastrado.</div>`;
                } else {
                    let html = `<div style="display: flex; flex-direction: column; gap: 1.5rem;">`;

                    resellerList.forEach((r, idx) => {
                        html += `
                        <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-glass); border-radius: 12px; padding: 1rem;">
                            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 0.5rem; margin-bottom: 0.75rem; gap: 0.5rem; flex-wrap: wrap;">
                                <strong style="font-size: 1.05rem; color: var(--accent-blue);">${r.name}</strong>
                                <div style="display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap;">
                                    <span style="font-size: 0.95rem; font-weight: bold; color: var(--accent-green);">Total a Pagar: ${fmtCurrency(r.totalFee)}</span>
                                    <button data-reseller-idx="${idx}" class="btn-reseller-single-pdf" style="padding:0.3rem 0.7rem;border-radius:6px;background:linear-gradient(135deg,#10b981,#059669);color:#fff;border:none;font-size:0.75rem;font-weight:700;cursor:pointer;">&#128196; Salvar PDF</button>
                                </div>
                            </div>
                            <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem; text-align: left;">
                                <thead>
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); color: var(--text-secondary);">
                                        <th style="padding: 0.4rem 0;">Cliente</th>
                                        <th style="padding: 0.4rem 0;">E-mail</th>
                                        <th style="padding: 0.4rem 0; text-align: right;">Mensalidade</th>
                                        <th style="padding: 0.4rem 0; text-align: right; color: var(--accent-blue);">Custo Revenda</th>
                                    </tr>
                                </thead>
                                <tbody>`;

                        r.clients.forEach(c => {
                            html += `
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.02);">
                                        <td style="padding: 0.4rem 0; font-weight: 500; color: #fff;">${c.name || 'Sem nome'}</td>
                                        <td style="padding: 0.4rem 0; color: var(--text-secondary);">${c.adminEmail || c.familyId}</td>
                                        <td style="padding: 0.4rem 0; text-align: right; color: var(--text-secondary);">${fmtCurrency(c.contractValue !== undefined ? Number(c.contractValue) : 19.90)}</td>
                                        <td style="padding: 0.4rem 0; text-align: right; font-weight: 600; color: #f472b6;">${fmtCurrency(c.resellerFee !== undefined ? Number(c.resellerFee) : 0)}</td>
                                    </tr>`;
                        });

                        html += `
                                </tbody>
                            </table>
                        </div>`;
                    });

                    html += `</div>`;
                    reportContentEl.innerHTML = html;

                    // Wire individual PDF buttons
                    reportContentEl.querySelectorAll('.btn-reseller-single-pdf').forEach(btn => {
                        btn.addEventListener('click', () => {
                            const idx = parseInt(btn.getAttribute('data-reseller-idx'), 10);
                            openPdfForResellers([resellerList[idx]]);
                        });
                    });
                }

                // Populate the dropdown selector for PDF export
                const selectResellerPdf = document.getElementById('select-reseller-pdf');
                if (selectResellerPdf) {
                    // Reset to default option
                    selectResellerPdf.innerHTML = '<option value="all">Todas as Revendas</option>';
                    resellerList.forEach((r, idx) => {
                        const opt = document.createElement('option');
                        opt.value = idx;
                        opt.textContent = r.name;
                        selectResellerPdf.appendChild(opt);
                    });
                }

                const modal = document.getElementById('modal-reseller-report');
                if (modal) modal.classList.add('active');

                // Global PDF button (based on selected option in dropdown)
                const btnPdf = document.getElementById('btn-reseller-pdf');
                if (btnPdf) {
                    btnPdf.onclick = () => {
                        if (!selectResellerPdf) return;
                        const val = selectResellerPdf.value;
                        if (val === 'all') {
                            openPdfForResellers(resellerList);
                        } else {
                            const idx = parseInt(val, 10);
                            if (resellerList[idx]) {
                                openPdfForResellers([resellerList[idx]]);
                            }
                        }
                    };
                }
            };
        }
    }

    // Wire Superadmin Create Form once
    const saNewFamilyForm = document.getElementById('sa-new-family-form');
    if (saNewFamilyForm) {
        saNewFamilyForm.onsubmit = async (e) => {
            e.preventDefault();
            const errEl = document.getElementById('sa-register-error');
            const succEl = document.getElementById('sa-register-success');
            if (errEl) errEl.classList.add('hidden');
            if (succEl) succEl.classList.add('hidden');

            const submitBtn = saNewFamilyForm.querySelector('.submit-btn');
            const originalHtml = submitBtn ? submitBtn.innerHTML : '';
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i data-lucide="loader" class="spin"></i>';
            }
            lucide.createIcons();

            const familyName = document.getElementById('sa-family-name').value;
            const adminName = document.getElementById('sa-admin-name').value;
            const email = document.getElementById('sa-email').value;
            const password = document.getElementById('sa-password').value;
            const extraEmailsRaw = document.getElementById('sa-extra-emails').value;
            const licenseDays = parseInt(document.getElementById('sa-license-days').value) || 30;

            const extraEmails = extraEmailsRaw ? extraEmailsRaw.split(',').map(e => e.trim()).filter(e => e) : [];
            const whatsapp = (document.getElementById('sa-whatsapp')?.value || '').replace(/\D/g,'');
            const welcomeMsg = document.getElementById('sa-welcome-msg')?.value || '';
            const contractValue = parseFloat(document.getElementById('sa-contract-value')?.value || '19.90') || 19.90;
            const paymentDayVal = document.getElementById('sa-payment-day')?.value;
            const dueDate = paymentDayVal !== '' && paymentDayVal !== undefined ? parseInt(paymentDayVal) : null;
            const isResold = document.getElementById('sa-is-resale')?.checked || false;
            const resellerName = document.getElementById('sa-reseller-name')?.value || '';
            const resellerFee = parseFloat(document.getElementById('sa-reseller-fee')?.value || '0') || 0;

            const result = await db.registerFamily(familyName, adminName, email, password, false, licenseDays, extraEmails, whatsapp, welcomeMsg, contractValue, dueDate, isResold, resellerName, resellerFee);

            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.innerHTML = originalHtml;
            }
            lucide.createIcons();

            if (result.ok) {
                if (succEl) {
                    succEl.textContent = result.msg;
                    succEl.classList.remove('hidden');
                }
                saNewFamilyForm.reset();
                const daysInput = document.getElementById('sa-license-days');
                if (daysInput) daysInput.value = '30';
                const resaleGroup = document.getElementById('sa-reseller-fields-group');
                if (resaleGroup) resaleGroup.style.display = 'none';
                await renderSuperadminPanel();
                if (succEl) setTimeout(() => succEl.classList.add('hidden'), 4000);
            } else {
                if (errEl) {
                    errEl.textContent = result.msg;
                    errEl.classList.remove('hidden');
                }
                if (errEl) setTimeout(() => errEl.classList.add('hidden'), 4000);
            }
        };
    }

    // Wire Superadmin Edit Family modal confirm once
    const btnEditFamilyConfirm = document.getElementById('btn-edit-family-confirm');
    if (btnEditFamilyConfirm) {
        btnEditFamilyConfirm.onclick = async () => {
            const errEl = document.getElementById('sa-edit-error');
            if (errEl) {
                errEl.textContent = '';
                errEl.classList.add('hidden');
            }

            const familyId = document.getElementById('sa-edit-family-id').value;
            const name = document.getElementById('sa-edit-family-name').value;
            const whatsapp = document.getElementById('sa-edit-whatsapp').value;
            const contractValue = parseFloat(document.getElementById('sa-edit-contract-value').value);
            const paymentDayVal = document.getElementById('sa-edit-payment-day').value;
            const dueDate = paymentDayVal !== '' && paymentDayVal !== undefined ? parseInt(paymentDayVal) : null;
            const isResold = document.getElementById('sa-edit-is-resale').checked;
            const resellerName = document.getElementById('sa-edit-reseller-name').value;
            const resellerFee = parseFloat(document.getElementById('sa-edit-reseller-fee')?.value || '0') || 0;
            const welcomeMsg = document.getElementById('sa-edit-welcome-msg').value;

            if (!name) {
                if (errEl) {
                    errEl.textContent = 'O nome da família é obrigatório.';
                    errEl.classList.remove('hidden');
                }
                return;
            }

            if (isNaN(contractValue)) {
                if (errEl) {
                    errEl.textContent = 'Informe um valor de mensalidade válido.';
                    errEl.classList.remove('hidden');
                }
                return;
            }

            const originalText = btnEditFamilyConfirm.innerHTML;
            btnEditFamilyConfirm.disabled = true;
            btnEditFamilyConfirm.innerHTML = '<i data-lucide="loader" class="spin"></i> Salvando...';
            lucide.createIcons();

            try {
                const success = await db.updateFamilyData(familyId, {
                    name,
                    whatsapp,
                    contractValue,
                    dueDate,
                    isResold,
                    resellerName,
                    resellerFee,
                    welcomeMsg
                });

                if (success) {
                    const modal = document.getElementById('modal-edit-family');
                    if (modal) modal.classList.remove('active');
                    alert('Cadastro do cliente atualizado com sucesso!');
                    await renderSuperadminPanel();
                } else {
                    throw new Error('Erro retornado pelo banco de dados.');
                }
            } catch (err) {
                console.error(err);
                if (errEl) {
                    errEl.textContent = 'Erro ao salvar alterações: ' + err.message;
                    errEl.classList.remove('hidden');
                }
            } finally {
                btnEditFamilyConfirm.disabled = false;
                btnEditFamilyConfirm.innerHTML = originalText;
                lucide.createIcons();
            }
        };
    }

    // Salvar WhatsApp de suporte global (Superadmin)
    const btnSaveSaSupportWa = document.getElementById('btn-sa-save-support-whatsapp');
    if (btnSaveSaSupportWa) {
        btnSaveSaSupportWa.onclick = async () => {
            const inputEl = document.getElementById('sa-support-whatsapp');
            if (!inputEl) return;
            const num = inputEl.value.replace(/\D/g, '');
            if (!num) return alert('Por favor, insira um número válido (apenas números com DDD).');

            const oldHtml = btnSaveSaSupportWa.innerHTML;
            btnSaveSaSupportWa.innerHTML = '<i data-lucide="loader" class="spin"></i>';
            lucide.createIcons();

            try {
                const success = await db.saveGlobalSupportWhatsApp(num);
                if (success) {
                    btnSaveSaSupportWa.innerHTML = '<i data-lucide="check"></i>';
                    alert('WhatsApp de suporte atualizado com sucesso!');
                    await updateSupportWhatsAppLinks();
                } else {
                    btnSaveSaSupportWa.innerHTML = '<i data-lucide="x"></i>';
                    alert('Erro ao salvar no servidor.');
                }
            } catch (e) {
                btnSaveSaSupportWa.innerHTML = '<i data-lucide="x"></i>';
                alert('Erro ao salvar: ' + e.message);
            }
            setTimeout(() => { btnSaveSaSupportWa.innerHTML = oldHtml; lucide.createIcons(); }, 2000);
        };
    }
}

// ============ CONTAS DO MÊS (MONTHLY COMMITMENTS) ============
let contasMonth = new Date().getMonth();
let contasYear  = new Date().getFullYear();
let currentContasTab = 'checklist'; // 'checklist' or 'setup'

function setupContasView() {
    const selM = document.getElementById('contas-month-select');
    const selY = document.getElementById('contas-year-select');
    if (!selM || !selY) return;

    populateYearOptions(selY);
    selM.value = contasMonth;
    selY.value = contasYear;

    selM.onchange = async (e) => {
        contasMonth = parseInt(e.target.value);
        await renderContasView();
    };
    selY.onchange = async (e) => {
        contasYear = parseInt(e.target.value);
        await renderContasView();
    };

    // Tab buttons switching
    const btnChecklist = document.getElementById('btn-contas-checklist');
    const btnSetup = document.getElementById('btn-contas-setup');
    const checklistContent = document.getElementById('contas-checklist-content');
    const setupContent = document.getElementById('contas-setup-content');

    if (btnChecklist && btnSetup) {
        btnChecklist.onclick = () => {
            btnChecklist.classList.add('active');
            btnSetup.classList.remove('active');
            checklistContent.classList.remove('hidden');
            setupContent.classList.add('hidden');
            currentContasTab = 'checklist';
            renderContasView();
        };

        btnSetup.onclick = () => {
            btnChecklist.classList.remove('active');
            btnSetup.classList.add('active');
            checklistContent.classList.add('hidden');
            setupContent.classList.remove('hidden');
            currentContasTab = 'setup';
            renderContasView();
        };
    }

    // Add commitment form submission
    const formAdd = document.getElementById('contas-add-form');
    if (formAdd) {
        formAdd.onsubmit = async (e) => {
            e.preventDefault();
            const name = document.getElementById('c-name').value.trim();
            const amount = parseFloat(document.getElementById('c-amount').value) || 0;
            const dueDay = parseInt(document.getElementById('c-due-day').value) || 10;
            const type = document.getElementById('c-type').value;

            if (name && amount > 0) {
                const btn = formAdd.querySelector('.submit-btn');
                const originalText = btn.textContent;
                btn.disabled = true;
                btn.innerHTML = '<i data-lucide="loader" class="spin" style="width:14px;height:14px;"></i> Salvando...';
                lucide.createIcons();

                await db.addCommitment({ name, amount, dueDay, type });

                formAdd.reset();
                btn.disabled = false;
                btn.textContent = originalText;

                await renderContasView();
            }
        };
    }
}

async function renderContasView() {
    const master = await db.getMaster();
    const commitments = master.commitments || [];
    const monthYear = `${contasYear}-${String(contasMonth + 1).padStart(2, '0')}`;
    const payments = (master.commitmentPayments && master.commitmentPayments[monthYear]) || {};

    if (currentContasTab === 'checklist') {
        const checklistContainer = document.getElementById('contas-checklist-list');
        if (!checklistContainer) return;

        if (commitments.length === 0) {
            checklistContainer.innerHTML = `
                <div class="glass-card" style="text-align: center; padding: 2rem; color: var(--text-secondary);">
                    <p style="margin: 0; font-size: 0.9rem;">Nenhuma conta recorrente cadastrada.</p>
                    <p style="margin: 0.5rem 0 0; font-size: 0.8rem; color: var(--text-muted);">Vá na aba "Gerenciar Contas" para começar!</p>
                </div>
            `;
            // Reset metrics
            document.getElementById('contas-paid-expenses').textContent = 'R$ 0,00';
            document.getElementById('contas-total-expenses').textContent = 'Total: R$ 0,00';
            document.getElementById('contas-received-incomes').textContent = 'R$ 0,00';
            document.getElementById('contas-total-incomes').textContent = 'Total: R$ 0,00';
            document.getElementById('contas-progress-fraction').textContent = '0/0';
            document.getElementById('contas-progress-pct').textContent = '0%';
            document.getElementById('contas-progress-fill').style.width = '0%';
            return;
        }

        // Sort commitments by due day
        const sortedCommitments = [...commitments].sort((a, b) => a.dueDay - b.dueDay);

        let totalExpenses = 0;
        let paidExpenses = 0;
        let totalIncomes = 0;
        let receivedIncomes = 0;

        let totalExpenseItems = 0;
        let paidExpenseItems = 0;

        checklistContainer.innerHTML = sortedCommitments.map(c => {
            const isPaid = !!payments[c.id];
            const itemTypeClass = c.type === 'income' ? 'income-commitment' : 'expense-commitment';
            
            if (c.type === 'income') {
                totalIncomes += c.amount;
                if (isPaid) receivedIncomes += c.amount;
            } else {
                totalExpenses += c.amount;
                totalExpenseItems++;
                if (isPaid) {
                    paidExpenses += c.amount;
                    paidExpenseItems++;
                }
            }

            const toggleIcon = isPaid ? 'check-circle' : 'circle';
            const toggleLabel = isPaid ? (c.type === 'income' ? 'Recebido' : 'Pago') : 'Pendente';
            const toggleClass = isPaid ? 'paid' : 'pending';

            return `
                <div class="commitment-item ${itemTypeClass} ${isPaid ? 'paid' : ''}">
                    <div>
                        <strong style="color: #fff; font-size: 0.95rem; display: block;">${c.name}</strong>
                        <span style="font-size: 0.75rem; color: var(--text-secondary); display: block; margin-top: 2px;">
                            ${c.type === 'income' ? 'A receber' : 'Vence'} dia ${c.dueDay} · <strong>${formatCurrency(c.amount)}</strong>
                        </span>
                    </div>
                    <button class="commitment-toggle-btn ${toggleClass}" data-id="${c.id}" data-paid="${isPaid ? 'true' : 'false'}">
                        <i data-lucide="${toggleIcon}" style="width:14px;height:14px;"></i> ${toggleLabel}
                    </button>
                </div>
            `;
        }).join('');

        // Update metrics
        document.getElementById('contas-paid-expenses').textContent = formatCurrency(paidExpenses);
        document.getElementById('contas-total-expenses').textContent = `Total: ${formatCurrency(totalExpenses)}`;
        document.getElementById('contas-received-incomes').textContent = formatCurrency(receivedIncomes);
        document.getElementById('contas-total-incomes').textContent = `Total: ${formatCurrency(totalIncomes)}`;

        // Progress bar (based on count of expense items)
        if (totalExpenseItems > 0) {
            const pct = Math.round((paidExpenseItems / totalExpenseItems) * 100);
            document.getElementById('contas-progress-fraction').textContent = `${paidExpenseItems}/${totalExpenseItems}`;
            document.getElementById('contas-progress-pct').textContent = `${pct}%`;
            document.getElementById('contas-progress-fill').style.width = `${pct}%`;
        } else {
            document.getElementById('contas-progress-fraction').textContent = '0/0';
            document.getElementById('contas-progress-pct').textContent = '0%';
            document.getElementById('contas-progress-fill').style.width = '0%';
        }

        // Bind toggle buttons events
        checklistContainer.querySelectorAll('.commitment-toggle-btn').forEach(btn => {
            btn.onclick = async () => {
                const id = btn.getAttribute('data-id');
                const wasPaid = btn.getAttribute('data-paid') === 'true';
                btn.disabled = true;
                
                await db.toggleCommitmentPayment(monthYear, id, !wasPaid);
                await renderContasView();
            };
        });

    } else if (currentContasTab === 'setup') {
        const setupContainer = document.getElementById('contas-setup-list');
        if (!setupContainer) return;

        if (commitments.length === 0) {
            setupContainer.innerHTML = '<p class="label" style="text-align:center;padding:2rem">Nenhuma conta cadastrada ainda.</p>';
            return;
        }

        const sortedCommitments = [...commitments].sort((a, b) => a.dueDay - b.dueDay);

        setupContainer.innerHTML = sortedCommitments.map(c => {
            const typeLabel = c.type === 'income' ? 'Receita (A Receber)' : 'Despesa (A Pagar)';
            const typeColor = c.type === 'income' ? 'var(--accent-blue)' : 'var(--accent-red)';
            
            return `
                <div class="glass-card" style="padding: 1rem; border: 1px solid var(--border-glass); background: rgba(255,255,255,0.02); border-radius: 16px; margin-bottom: 0.5rem; display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <strong style="color: #fff; font-size: 0.95rem; display: block;">${c.name}</strong>
                        <span style="font-size: 0.75rem; color: var(--text-secondary); display: block; margin-top: 3px;">
                            ${formatCurrency(c.amount)} · Vence dia ${c.dueDay}
                        </span>
                        <span style="font-size: 0.65rem; color: ${typeColor}; font-weight: bold; text-transform: uppercase; display: block; margin-top: 2px;">
                            ${typeLabel}
                        </span>
                    </div>
                    <button class="btn-delete-commitment" data-id="${c.id}" style="background: none; border: none; color: var(--accent-red); cursor: pointer; padding: 6px; border-radius: 8px; display: flex; align-items: center; justify-content: center; transition: all 0.2s;" title="Excluir conta" onmouseover="this.style.background='rgba(244,63,94,0.1)'" onmouseout="this.style.background='none'">
                        <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                    </button>
                </div>
            `;
        }).join('');

        // Bind delete buttons events
        setupContainer.querySelectorAll('.btn-delete-commitment').forEach(btn => {
            btn.onclick = async () => {
                const id = btn.getAttribute('data-id');
                const commitment = commitments.find(c => c.id === id);
                if (commitment && confirm(`Deseja realmente excluir a conta recorrente "${commitment.name}"?`)) {
                    btn.disabled = true;
                    await db.removeCommitment(id);
                    await renderContasView();
                }
            };
        });
    }

    lucide.createIcons();
}

// ============ GLOBAL EVENTS ============
function setupGlobalEvents() {
    document.addEventListener('click', async (e) => {
        const del = e.target.closest('[data-delete]');
        if (del && confirm('Apagar este lançamento?')) {
            await db.deleteTransaction(del.getAttribute('data-delete'));
            await renderDashboard();
            if (document.getElementById('view-insights').classList.contains('active')) await renderInsights();
            if (document.getElementById('view-cartao').classList.contains('active')) await renderCardView();
        }

        const delCatGoal = e.target.closest('[data-delete-catgoal]');
        if (delCatGoal && confirm('Remover este limite?')) {
            await db.removeCategoryGoal(delCatGoal.getAttribute('data-delete-catgoal'));
            await renderDashboard();
        }

        const delDream = e.target.closest('[data-delete-dream]');
        if (delDream && confirm('Remover este sonho?')) {
            await db.removeSavingsGoal(delDream.getAttribute('data-delete-dream'));
            await renderDashboard();
        }

        const editDreamBtn = e.target.closest('[data-edit-dream]');
        if (editDreamBtn) {
            const dreamId = editDreamBtn.getAttribute('data-edit-dream');
            const dreamName = editDreamBtn.getAttribute('data-dream-name');
            const curTarget = editDreamBtn.getAttribute('data-dream-target');
            const curBank = editDreamBtn.getAttribute('data-dream-bank');

            const master = await db.getMaster();
            const accounts = (master && master.accounts ? master.accounts.map(a => typeof a === 'string' ? a : a.name) : []).filter(Boolean);
            if (accounts.length === 0) accounts.push('Conta Principal');

            const newTarget = prompt(`Editar valor alvo da Poupança "${dreamName}" (R$):`, curTarget);
            if (newTarget === null) return;
            const targetVal = parseFloat(newTarget.replace(',', '.'));
            if (isNaN(targetVal) || targetVal <= 0) {
                alert('Valor inválido.');
                return;
            }

            let bankPrompt = `Selecione o número da Conta/Banco onde está aplicada esta Reserva:\n`;
            accounts.forEach((acc, i) => {
                bankPrompt += `${i + 1} - ${acc}\n`;
            });
            const bankChoice = prompt(bankPrompt, accounts.findIndex(a => a.toLowerCase() === (curBank || '').toLowerCase()) + 1 || 1);
            if (bankChoice === null) return;
            const bIdx = parseInt(bankChoice, 10) - 1;
            const chosenBank = (bIdx >= 0 && bIdx < accounts.length) ? accounts[bIdx] : accounts[0];

            await db.updateSavingsGoal(dreamId, { target: targetVal, bank: chosenBank });
            await renderDashboard();
        }

        const changeAccBtn = e.target.closest('[data-change-acc]');
        if (changeAccBtn) {
            const txId = changeAccBtn.getAttribute('data-change-acc');
            const allTxs = await db.getTransactions();
            const targetTx = allTxs.find(t => t.id === txId);
            if (targetTx) {
                const master = await db.getMaster();
                const accounts = (master && master.accounts ? master.accounts.map(a => typeof a === 'string' ? a : a.name) : []).filter(Boolean);
                if (accounts.length === 0) accounts.push('Conta Principal');

                let promptMsg = `Selecione o número da nova conta para este lançamento:\n`;
                accounts.forEach((acc, i) => {
                    promptMsg += `${i + 1} - ${acc}\n`;
                });
                const choice = prompt(promptMsg);
                if (choice !== null) {
                    const idx = parseInt(choice, 10) - 1;
                    if (idx >= 0 && idx < accounts.length) {
                        const chosenAcc = accounts[idx];
                        let cleanDesc = (targetTx.description || '').replace(/\s*\[conta:[^\]]+\]/gi, '').trim();
                        cleanDesc = `${cleanDesc} [conta: ${chosenAcc}]`;
                        await db.updateTransaction(txId, { description: cleanDesc });
                        await renderDashboard();
                        if (document.getElementById('view-insights').classList.contains('active')) await renderInsights();
                    } else {
                        alert('Opção inválida.');
                    }
                }
            }
        }

        if (e.target.classList.contains('modal-overlay'))    e.target.classList.remove('active');
        if (e.target.closest('[data-close]')) e.target.closest('.modal-overlay').classList.remove('active');
    });

    const btnAddGoal = document.getElementById('btn-add-multi-goal');
    if(btnAddGoal) {
        btnAddGoal.onclick = async () => {
            updateCategoryOptionsForm('g-category', 'expense');
            // Popula os bancos cadastrados para a reserva
            const bankSelect = document.getElementById('g-dream-bank');
            if (bankSelect) {
                const accounts = await db.getAccounts(true);
                const accNames = accounts.map(a => typeof a === 'string' ? a : a.name).filter(Boolean);
                if (accNames.length > 0) {
                    bankSelect.innerHTML = accNames.map(a => `<option value="${a}">🏦 ${a}</option>`).join('');
                } else {
                    bankSelect.innerHTML = '<option value="Conta Principal">🏦 Conta Principal</option>';
                }
            }
            document.getElementById('modal-goal').classList.add('active');
        };
    }

    const btnPrintContract = document.getElementById('btn-print-contract');
    if (btnPrintContract) {
        btnPrintContract.onclick = () => {
            if (_selectedContractFamily) {
                printSignedContract(_selectedContractFamily);
            }
        };
    }
}

function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item[data-view]');
    navItems.forEach(item => {
        item.onclick = async () => {
            const target = item.getAttribute('data-view');
            navItems.forEach(n => n.classList.remove('active'));
            document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
            item.classList.add('active');
            document.getElementById(`view-${target}`).classList.add('active');
            
            // Oculta o balão flutuante na aba Investimentos (já tem Assistente IA dedicado)
            const floatingAiBtn = document.getElementById('floating-ai-chat-btn');
            if (floatingAiBtn) floatingAiBtn.style.display = target === 'investimentos' ? 'none' : '';

            // Invalida cache ao mudar de tela para garantir dados atualizados do banco
            db.invalidateCache();
            
            if (target === 'dashboard') await renderDashboard();
            if (target === 'insights') await renderInsights();
            if (target === 'cartao') await renderCardView();
            if (target === 'contas') await renderContasView();
            if (target === 'investimentos') {
                await renderInvestmentsView({
                    getTransactionsFn: () => db.getTransactions(),
                    getMasterFn: () => db.getMaster(),
                    getCurrentUserFn: () => db.getCurrentUser(),
                    isCardTransactionFn: isCardTransaction
                });
            }
        };
    });

    const headerInvestBtn = document.getElementById('btn-header-invest');
    if (headerInvestBtn) {
        headerInvestBtn.onclick = () => {
            const navBtn = document.querySelector('.nav-item[data-view="investimentos"]');
            if (navBtn) navBtn.click();
        };
    }
    document.getElementById('add-transaction-btn').onclick = async () => {
        document.getElementById('modal-transaction').classList.add('active');
        // data travada em HOJE (dia certo, no fuso do aparelho) — o campo continua editável
        const campoData = document.getElementById('t-date');
        campoData.value = hojeISO();
        campoData.min = '';           // sem restrição: a pessoa pode escolher qualquer dia
        campoData.max = '';
        campoData.readOnly = false;   // pode alterar quando quiser
        const form = document.getElementById('transaction-form');
        if (form) {
            const expRadio = form.querySelector('input[name="type"][value="expense"]');
            if (expRadio) expRadio.checked = true;
            const contaRadio = form.querySelector('input[name="payment_method"][value="conta"]');
            if (contaRadio) contaRadio.checked = true;
            const cardGroup = document.getElementById('card-selection-group');
            const accountGroup = document.getElementById('account-selection-group');
            const transferGroup = document.getElementById('transfer-selection-group');
            const savingsGoalGroup = document.getElementById('savings-goal-group');
            const paymentMethodSelector = form.querySelector('.type-selector');
            const catFormGroup = document.getElementById('t-category') ? document.getElementById('t-category').closest('.form-group') : null;
            if (cardGroup) cardGroup.classList.add('hidden');
            if (accountGroup) accountGroup.classList.remove('hidden');
            if (transferGroup) transferGroup.classList.add('hidden');
            if (savingsGoalGroup) savingsGoalGroup.classList.add('hidden');
            if (paymentMethodSelector) paymentMethodSelector.classList.remove('hidden');
            if (catFormGroup) catFormGroup.classList.remove('hidden');
            updateCategoryOptionsForm('t-category', 'expense');
        }
        await populateCardsAndAccountsOptions();
        // Se um banco específico estiver selecionado no dashboard, pré-seleciona no modal
        if (dashSelectedBank && dashSelectedBank !== 'all') {
            const accSel = document.getElementById('t-account-name');
            if (accSel && [...accSel.options].some(o => o.value === dashSelectedBank)) {
                accSel.value = dashSelectedBank;
            }
            const trSrc = document.getElementById('transfer-source-account');
            if (trSrc && [...trSrc.options].some(o => o.value === dashSelectedBank)) {
                trSrc.value = dashSelectedBank;
            }
        }
    };
}

// ============ CARTÕES ATIVOS (fonte única) ============
/**
 * Lista oficial de cartões do app. Um nome só é cartão se:
 *  • está cadastrado em master.cards, OU
 *  • aparece em lançamento marcado como cartão ([cartão] / categoria Cartão de Crédito), OU
 *  • é o Nubank/Nubank (erro de digitação) — sempre tratado como cartão.
 * Nomes em master.deletedCardNames NÃO entram.
 */
async function getActiveCards(forceRefresh = false) {
    const [master, allTxs] = await Promise.all([
        db.getMaster(forceRefresh),
        db.getTransactions(forceRefresh)
    ]);
    const deletedSet = new Set(((master && master.deletedCardNames) || []).map(n => normalizeString(n)));
    const isDeleted = (n) => deletedSet.has(normalizeString(n));

    const byKey = new Map();
    const add = (name, data = {}) => {
        const clean = String(name || '').replace(/\s+/g, ' ').trim();
        if (!clean || clean.startsWith('[') || isDeleted(clean)) return;
        const key = normalizeString(clean);
        if (!byKey.has(key)) {
            byKey.set(key, { id: '', name: clean, closingDay: 5, dueDay: 12, limit: 0, ...data });
        } else {
            byKey.set(key, { ...byKey.get(key), ...data });
        }
    };

    // Fonte única: os cartões CADASTRADOS. Nada de inventar cartão a partir de
    // nomes soltos nos lançamentos (trazia "Nubanck", "nuback luis", cartões de
    // outras pessoas, etc. e duplicava a lista).
    ((master && master.cards) || []).forEach(c => { if (c && c.name) add(c.name, c); });

    return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name));
}

// ============ PAINEL: FECHAMENTO & MELHOR DIA DE COMPRA ============
async function renderInvoicePanel() {
    let host = document.getElementById('fatura-engine-panel');
    if (!host) {
        // O painel ainda não foi montado nesta aba: monta agora em vez de desistir calado
        mountInvoicePanel();
        host = document.getElementById('fatura-engine-panel');
    }
    if (!host) {
        console.warn('renderInvoicePanel: não consegui criar o painel na aba Cartão');
        return;
    }

    host.innerHTML = '<div style="color:#a5b4fc;font-size:.85rem;padding:.5rem">Carregando faturas…</div>';
    try {
    const allTxsNow = await db.getTransactions();
    const cards = await getActiveCards();

    if (!cards.length) {
        host.innerHTML = '<div style="text-align:center;padding:1rem 0;color:var(--text-muted);font-size:.85rem">Nenhum cartão ativo. Clique em <strong>Cartões</strong> para cadastrar um cartão com fechamento, vencimento e limite.</div>';
        return;
    }

    const allTxs = allTxsNow;
    const cardNames = cards.map(c => c.name.toLowerCase().trim());
    const cardTxs = allTxs.filter(t => t.category === 'Pagamento de Fatura' || isCardTransaction(t, cardNames));
    const cardOfTx = (t) => {
        const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
        const name = m ? m[1].trim() : '';
        return cards.find(c => normalizeString(c.name) === normalizeString(name)) || null;
    };
    const groups = buildInvoices(cardTxs, cardOfTx);
    // Cálculo POR CARTÃO: o pagamento de um cartão não vira crédito dos outros.
    const _porCartaoSettled = settleInvoicesPorCartao(groups, cards.map(c => c.name));
    const settledPorCartao = _porCartaoSettled.porCartao;
    const settled = _porCartaoSettled.porFatura;   // totais do mês (usados no resumo geral)
    const hojeKey = monthKey(new Date());

    const show = currentCardFilter ? cards.filter(c => normalizeString(c.name) === normalizeString(currentCardFilter)) : cards;

    const blocos = show.map(c => {
        const b = bestPurchaseDay(c);
        // Fatura do CICLO ABERTO (o que ainda não fechou) = soma das compras do cartão nele
        const hojeRef = new Date();
        // Fatura em que a compra de HOJE entra (depois do fechamento → mês seguinte)
        const cicloAbertoKey = displayCycle(hojeRef.toISOString(), c, hojeRef).key;
        // Fatura que JÁ FECHOU: o mês anterior ao ciclo aberto
        const fechadaKey = (() => {
            const [y, m] = cicloAbertoKey.split('-').map(Number);
            const d = new Date(y, m - 2, 1);   // m-2 porque m é 1..12
            return monthKey(d);
        })();
        const mesesDoCartao = settledPorCartao[c.name] || {};
        const valorFatura = (key) => (mesesDoCartao[key] && mesesDoCartao[key].aberto) || 0;
        const fechada = valorFatura(fechadaKey);
        const atual = valorFatura(cicloAbertoKey);
        const proxima = atual;   // a caixa da direita é a MESMA fatura aberta
        const limite = Number(c.limit) || 0;
        // O limite é único do cartão: soma tudo que está em aberto (faturas anteriores + ciclo aberto + próxima)
        const emAbertoDoCartao = Object.keys(mesesDoCartao).reduce((soma, k) => soma + (mesesDoCartao[k].aberto || 0), 0);
        // `emAbertoDoCartao` já soma TODAS as faturas em aberto, inclusive o ciclo aberto
        // e a próxima. Somar `atual + proxima` de novo contava a mesma fatura duas vezes
        // (era o "R$ 8,98" fantasma: 30 da fatura + 8,98 de resto do limite).
        const usado = emAbertoDoCartao;
        const pct = limite > 0 ? Math.min(100, Math.round(usado / limite * 100)) : 0;
        const corBarra = pct >= 90 ? 'var(--accent-red)' : pct >= 70 ? '#fbbf24' : 'var(--accent-green)';
        const cor = b.isBestWindow ? 'var(--accent-green)' : '#fbbf24';
        const dd = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

        const limiteHtml = limite > 0
            ? `<div style="margin-top:.15rem">
                 <div style="display:flex;justify-content:space-between;font-size:.68rem;color:var(--text-muted)"><span>Limite disponível</span><span><strong style="color:#e2e8f0">${formatCurrency(Math.max(0, limite - usado))}</strong> de ${formatCurrency(limite)}</span></div>
                 <div style="height:6px;border-radius:99px;background:rgba(255,255,255,.08);margin-top:.25rem;overflow:hidden"><div style="height:100%;width:${pct}%;background:${corBarra};border-radius:99px"></div></div>
               </div>`
            : `<div style="font-size:.72rem;color:var(--text-muted);margin-top:.15rem;display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap">
                 <span>Sem limite definido</span>
                 <button class="btn-set-limit" data-card-name="${c.name}" data-card-id="${c.id || ''}" style="background:rgba(99,102,241,.18);border:1px solid rgba(99,102,241,.4);color:#c7d2fe;cursor:pointer;padding:3px 8px;border-radius:6px;font-size:.72rem">Definir limite</button>
               </div>`;

        return `
        <div style="background:rgba(0,0,0,.22);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:.85rem;display:flex;flex-direction:column;gap:.5rem">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;flex-wrap:wrap">
                <div style="font-weight:700;font-size:.95rem;color:#fff">${c.name}</div>
                <div style="font-size:.7rem;color:var(--text-muted)">fecha dia <strong style="color:#e2e8f0">${c.closingDay || 5}</strong> · vence dia <strong style="color:#e2e8f0">${c.dueDay || 12}</strong></div>
            </div>
            ${limiteHtml}
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:.5rem">
                <div style="background:rgba(56,189,248,.08);border-radius:10px;padding:.5rem .6rem">
                    <div class="label" style="font-size:.6rem">Fatura de ${mesNome(fechadaKey)} (fechada)</div>
                    <div style="font-weight:700;font-size:.9rem;color:var(--text-muted)">${formatCurrency(fechada)}</div>
                </div>
                <div style="background:rgba(16,185,129,.08);border-radius:10px;padding:.5rem .6rem">
                    <div class="label" style="font-size:.6rem">Fatura de ${mesNome(cicloAbertoKey)} (aberta)</div>
                    <div style="font-weight:700;font-size:.9rem;color:var(--accent-green)">${formatCurrency(atual)}</div>
                </div>
            </div>
            <div style="background:rgba(255,255,255,.04);border-left:3px solid ${cor};border-radius:8px;padding:.5rem .6rem;font-size:.78rem;color:#e2e8f0;line-height:1.45">
                <strong style="color:${cor}">${b.isBestWindow ? '✅ Melhor momento para comprar' : '⏳ Aguarde para comprar'}</strong><br>
                Comprando <strong>hoje</strong>, cai na fatura de <strong>${mesNome(b.bestInvoiceKey)}</strong> — vence <strong>${dd(b.bestInvoiceDue)}</strong>.
                <div style="margin-top:.25rem;color:#a5b4fc;font-size:.72rem">🎯 Nesta fatura ainda entram compras até <strong>${dd(b.bestEnd)}</strong> (fechamento do dia ${c.closingDay || 5}).${b.isBestWindow ? '' : ` Faltam <strong>${b.daysToClose} dia(s)</strong> para o fechamento.`}</div>
                <div style="margin-top:.2rem;color:#94a3b8;font-size:.7rem">💡 Para antecipar: pague a fatura antes do vencimento em Contas &amp; Faturas — o limite volta na hora.</div>
            </div>
        </div>`;
    }).join('');

    const proximoKey = (() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return monthKey(d); })();
    const futurasSet = new Set(Object.keys(groups).sort().filter(k => k >= hojeKey));
    [hojeKey, proximoKey].forEach(k => futurasSet.add(k));
    const futuras = Array.from(futurasSet).sort().slice(0, 8);
    const agenda = futuras.map(k => {
        const g = groups[k] || { byCard: {}, total: 0, payments: 0 };
        // Cada cartão mostra a SUA fatura daquele mês (settledPorCartao), nunca o total
        // do mês repetido para todos — era daqui que vinha o valor fantasma.
        const linhas = show.map(c => {
            const doCartao = (settledPorCartao[c.name] || {})[k];
            const aberto = doCartao ? doCartao.aberto : 0;
            const compras = (g.byCard[c.name] && g.byCard[c.name].total) || 0;
            if (compras <= 0 && aberto <= 0) return null;
            const quitada = aberto <= 0.005 && compras > 0;
            return `<div style="display:flex;justify-content:space-between;gap:.5rem;align-items:center;padding:.3rem .55rem;background:rgba(0,0,0,.18);border-radius:7px;font-size:.76rem">
                <span style="color:#cbd5e1">${c.name}</span>
                <span style="color:${quitada ? 'var(--accent-green)' : 'var(--accent-red)'};font-weight:700">${quitada ? 'Quitada ✅' : formatCurrency(aberto)}</span>
            </div>`;
        }).filter(Boolean).join('');
        return `<div style="padding:.45rem .6rem;background:rgba(0,0,0,.2);border-radius:8px">
            <div style="color:#cbd5e1;font-weight:600;font-size:.8rem;margin-bottom:.3rem">${mesNome(k)}</div>
            <div style="display:flex;flex-direction:column;gap:.22rem">${linhas || '<span style="color:var(--text-muted);font-size:.74rem">sem compras</span>'}</div>
        </div>`;
    }).join('') || '<div style="color:var(--text-muted);font-size:.8rem;text-align:center;padding:.5rem">Sem compras lançadas em cartão ainda.</div>';

    const avisoFiltro = currentCardFilter
        ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.6rem;font-size:.74rem;color:#a5b4fc;background:rgba(99,102,241,.12);border:1px solid rgba(99,102,241,.3);border-radius:8px;padding:.35rem .6rem">
             <span>Mostrando só: <strong>${currentCardFilter}</strong></span>
             <button id="btn-limpar-filtro-cartao" style="background:none;border:none;color:#c7d2fe;cursor:pointer;font-size:.72rem;text-decoration:underline">ver todos</button>
           </div>`
        : '';
    host.innerHTML = `
        ${avisoFiltro}
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:.75rem">${blocos}</div>
        <div style="margin-top:.9rem;border-top:1px solid rgba(255,255,255,.08);padding-top:.75rem">
            <div class="label" style="margin-bottom:.5rem">📅 Próximas faturas (por competência bancária)</div>
            ${agenda}
        </div>`;

    const btnLimpar = host.querySelector('#btn-limpar-filtro-cartao');
    if (btnLimpar) btnLimpar.onclick = async () => {
        currentCardFilter = '';
        const sel = document.getElementById('card-account-filter');
        if (sel) sel.value = '';
        await renderCardView(false);
    };

    host.querySelectorAll('.btn-set-limit').forEach(btn => {
        btn.onclick = async () => {
            const cardName = btn.dataset.cardName;
            const cardId = btn.dataset.cardId;
            const cards = await getActiveCards();
            const card = cards.find(c => normalizeString(c.name) === normalizeString(cardName)) || { id: cardId, name: cardName };
            openCardEditor(card);
        };
    });
    } catch (err) {
        console.error('renderInvoicePanel falhou:', err);
        host.innerHTML = `<div style="color:#fca5a5;font-size:.82rem;padding:.5rem;line-height:1.5">
            <strong>Não foi possível montar as faturas.</strong><br>
            <span style="opacity:.8">${String(err && err.message || err)}</span>
        </div>`;
    }
}

function mountInvoicePanel() {
    const view = document.getElementById('view-cartao');
    if (!view) return;
    if (document.getElementById('fatura-engine-panel')) return;
    const anchorCard = view.querySelector('.glass-card');
    if (!anchorCard || !anchorCard.parentNode) return;
    const box = document.createElement('div');
    box.className = 'glass-card';
    box.style.cssText = 'padding:1rem;margin-bottom:1rem;border:1px solid rgba(99,102,241,.3);background:linear-gradient(135deg,rgba(99,102,241,.10),rgba(16,185,129,.05))';
    box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-bottom:.6rem;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:.45rem">
                <i data-lucide="calendar-clock" style="width:18px;height:18px;color:#a5b4fc"></i>
                <h3 style="margin:0;font-size:.98rem;color:#fff">Fechamento &amp; melhor dia de compra</h3>
            </div>
            <div style="display:flex;gap:.4rem">
                <button id="fatura-engine-new" class="text-btn" style="font-size:.72rem;padding:.3rem .6rem;background:rgba(99,102,241,.25);border:1px solid rgba(99,102,241,.45);color:#c7d2fe;border-radius:6px">+ Cartão</button>
                <button id="fatura-engine-refresh" class="text-btn" style="font-size:.72rem;padding:.3rem .6rem;background:rgba(255,255,255,.06);border-radius:6px">Atualizar</button>
            </div>
        </div>
        <div id="fatura-engine-panel"></div>`;
    try {
        anchorCard.parentNode.insertBefore(box, anchorCard.nextSibling);
    } catch (e) {
        console.warn('mountInvoicePanel: não foi possível inserir o painel', e);
        return;
    }
    if (!document.getElementById('fatura-engine-panel')) {
        console.warn('mountInvoicePanel: painel não entrou no DOM');
    }
    const btn = document.getElementById('fatura-engine-refresh');
    if (btn) btn.onclick = () => renderInvoicePanel();
    const btnNovo = document.getElementById('fatura-engine-new');
    if (btnNovo) btnNovo.onclick = () => openCardEditor(null);
    if (window.lucide) lucide.createIcons();
}

// ============ CARTÃO DE CRÉDITO ============
let currentCardFilter = '';
function setupCardFilter() {
    const selM = document.getElementById('card-month-select');
    const selY = document.getElementById('card-year-select');
    const selAcc = document.getElementById('card-account-filter');
    if (!selM || !selY || !selAcc) return;
    populateYearOptions(selY);
    selM.value = cardMonth;
    selY.value = cardYear;
    const selD = document.getElementById('card-day-select');
    populateDayOptions(selD, cardMonth, cardYear, cardDay);
    atualizarDestaquePeriodo('card-period-text', cardMonth, cardYear, cardDay);
    selM.onchange = async (e) => {
        cardMonth = parseInt(e.target.value);
        populateDayOptions(selD, cardMonth, cardYear, cardDay);
        atualizarDestaquePeriodo('card-period-text', cardMonth, cardYear, cardDay);
        await renderCardView();
    };
    selY.onchange = async (e) => {
        cardYear = parseInt(e.target.value);
        populateDayOptions(selD, cardMonth, cardYear, cardDay);
        atualizarDestaquePeriodo('card-period-text', cardMonth, cardYear, cardDay);
        await renderCardView();
    };
    if (selD) {
        selD.onchange = async (e) => {
            cardDay = e.target.value;
            atualizarDestaquePeriodo('card-period-text', cardMonth, cardYear, cardDay);
            await renderCardView();
        };
    }
    selAcc.onchange = async (e) => { currentCardFilter = e.target.value; await renderCardView(false); await renderInvoicePanel().catch(() => {}); };
}

function normalizeString(str) {
    return str ? str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() : '';
}

// Helper: Extract unique card identifiers from a list of transactions
function extractUniqueCardIds(txs, registeredCards = []) {
    const ids = new Set();
    const getCanonical = (name) => {
        const clean = name.trim();
        const found = registeredCards.find(c => c && c.name && normalizeString(c.name) === normalizeString(clean));
        return found ? found.name.trim() : clean;
    };
    txs.forEach(t => {
        const desc = (t.description || '').replace(/\s*\[imp:[^\]]+\]/gi, '');
        const match = desc.match(/\[conta:\s*([^\]]+)\]/i);
        if (match) {
            ids.add(getCanonical(match[1]));
        }
    });
    return ids;
}
async function renderCardView(updateFilterOptions = true) {
    mountInvoicePanel();
    const [allTxs, familyMembers, masterConfig] = await Promise.all([
        db.getTransactions(),
        db.getFamilyMembers(),
        db.getMaster()
    ]);

    const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
    // isCardTx: inclui Pagamento de Fatura para exibição na view de cartão
    const isCardTx = (t) => {
        if (t.category === 'Pagamento de Fatura') return true;
        return isCardTransaction(t, cardNames);
    };

    const allCardTxs = allTxs.filter(isCardTx);

    // Filtra transações do mês selecionado
    const monthTxs = allCardTxs.filter(t => {
        const d = new Date(t.date);
        if (d.getMonth() !== Number(cardMonth) || d.getFullYear() !== Number(cardYear)) return false;
        if (cardDay !== 'all' && d.getDate() !== Number(cardDay)) return false;
        return true;
    });

    // Filtra transações acumuladas ATÉ o mês selecionado
    const accumTxs = allCardTxs.filter(t => {
        const d = new Date(t.date);
        return d.getFullYear() < cardYear || (d.getFullYear() === cardYear && d.getMonth() <= cardMonth);
    });

    // Extrair contas únicas se precisarmos atualizar o select
    if (updateFilterOptions) {
        // Usa a mesma lista de cartões ativos do painel, para o seletor não ficar diferente da tela
        const ativos = await getActiveCards();
        const accSet = new Set(ativos.map(c => c.name));
        const selAcc = document.getElementById('card-account-filter');
        const oldVal = currentCardFilter;
        selAcc.innerHTML = '<option value="">💳 Todos os Cartões</option>' + 
                           Array.from(accSet).sort().map(c => `<option value="${c}">${c}</option>`).join('');
        if (accSet.has(oldVal)) {
            selAcc.value = oldVal;
        } else {
            selAcc.value = '';
            currentCardFilter = '';
        }
    }

    // Aplica o filtro de cartão se houver (comparação insensível a maiúsculas/minúsculas)
    const applyAccountFilter = (txs) => currentCardFilter 
        ? txs.filter(t => {
            const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
            return m && normalizeString(m[1]) === normalizeString(currentCardFilter);
        })
        : txs;

    const filteredMonthTxs = applyAccountFilter(monthTxs);
    const filteredAccumTxs = applyAccountFilter(accumTxs);

    // Atualiza o título do cabeçalho do cartão dinamicamente
    const cardTitleEl = document.querySelector('#view-cartao .glass-card h3');
    if (cardTitleEl) {
        cardTitleEl.textContent = currentCardFilter ? `Cartão: ${currentCardFilter}` : 'Cartão de Crédito';
    }

    // Separa pagamentos e compras do MÊS (para visualização no topo)
    const monthPayments = filteredMonthTxs.filter(t => t.category === 'Pagamento de Fatura' || t.type === 'income');
    const monthExpenses = filteredMonthTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura');

    let totalMonthPayments = monthPayments.reduce((s, t) => s + t.amount, 0);
    let totalMonthExpenses = monthExpenses.reduce((s, t) => s + t.amount, 0);

    // Separa pagamentos e compras ACUMULADAS (para saldo devedor)
    const accumPayments = filteredAccumTxs.filter(t => t.category === 'Pagamento de Fatura' || t.type === 'income');
    const accumExpenses = filteredAccumTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura');

    const totalAccumPayments = accumPayments.reduce((s, t) => s + t.amount, 0);
    const totalAccumExpenses = accumExpenses.reduce((s, t) => s + t.amount, 0);

    let owes = totalAccumExpenses - totalAccumPayments;

    // ---- Competência de fatura (fechamento do cartão) ----
    const registeredCards = await getActiveCards();
    const deletedSet = new Set(((masterConfig && masterConfig.deletedCardNames) || []).map(n => normalizeString(n)));
    const activeCards = registeredCards;
    const cardOfTx = (t) => {
        const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
        const name = m ? m[1].trim() : (t.cardId || '');
        return activeCards.find(c => normalizeString(c.name) === normalizeString(name)) || null;
    };
    const faturaKey = keyFromMonthYear(cardMonth, cardYear);
    const visibleCards = currentCardFilter
        ? activeCards.filter(c => normalizeString(c.name) === normalizeString(currentCardFilter))
        : activeCards;
    const groups = buildInvoices(allCardTxs.filter(t => {
        if (deletedSet.has(normalizeString((t.description || '').match(/\[conta:\s*([^\]]+)\]/i) ? (t.description.match(/\[conta:\s*([^\]]+)\]/i) || [])[1] : ''))) return false;
        return true;
    }), cardOfTx);

    const visibleNames = visibleCards.map(c => c.name);
    const settled = settleInvoices(groups, visibleNames);
    const sel = settled[faturaKey] || { compras: 0, pago: 0, aberto: 0 };
    let comprasFatura = sel.compras;
    let pagFatura = sel.pago;
    const abertoFatura = sel.aberto;

    // total de todas as faturas abertas
    const hojeKey = monthKey(new Date());
    let abertoTotal = 0;
    Object.keys(settled).forEach(k => { if (k >= hojeKey) abertoTotal += settled[k].aberto; });
    if (abertoTotal === 0) Object.keys(settled).forEach(k => { abertoTotal += settled[k].aberto; });

    // O resumo passa a refletir a fatura do mês escolhido
    if (activeCards.length) {
        totalMonthExpenses = comprasFatura;
        totalMonthPayments = pagFatura;
        owes = (!currentCardFilter && abertoTotal > 0) ? abertoTotal : abertoFatura;
    }

    // Compras sempre em vermelho com sinal de menos; pagamentos em verde com mais
    const expEl = document.getElementById('card-total-expenses');
    expEl.style.color = 'var(--accent-red)';
    expEl.textContent = '- ' + formatCurrency(totalMonthExpenses);

    const payEl = document.getElementById('card-total-payments');
    payEl.style.color = 'var(--accent-green)';
    payEl.textContent = '+ ' + formatCurrency(totalMonthPayments);

    const balanceEl = document.getElementById('card-balance');
    const lblBal = balanceEl && balanceEl.parentElement ? balanceEl.parentElement.querySelector('.label') : null;
    if (owes > 0) {
        balanceEl.style.color = 'var(--accent-red)';
        balanceEl.textContent = '- ' + formatCurrency(owes);
        if (lblBal) lblBal.textContent = 'Fatura em Aberto (a pagar)';
    } else {
        balanceEl.style.color = 'var(--accent-green)';
        balanceEl.textContent = '+ ' + formatCurrency(Math.abs(owes));
        if (lblBal) lblBal.textContent = 'Fatura em Aberto (paga / zerada)';
    }

    // Render card balance breakdown dynamically
    const breakdownEl = document.getElementById('card-balance-breakdown');
    if (breakdownEl) {
        if (currentCardFilter) {
            breakdownEl.style.display = 'none';
            breakdownEl.innerHTML = '';
        } else {
            const cardBalances = [];
            const registeredCards = masterConfig && masterConfig.cards || [];
            const getCanonicalCardName = (name) => {
                const clean = name.trim();
                const found = registeredCards.find(c => c && c.name && normalizeString(c.name) === normalizeString(clean));
                return found ? found.name.trim() : clean;
            };

            // Só os cartões CADASTRADOS. Nomes soltos nos lançamentos (variações de
            // digitação, cartões de outras pessoas) não entram mais nesta lista.
            const accSet = new Set();
            let hasGenericTxs = false;
            allCardTxs.forEach(t => {
                const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
                if (!m) hasGenericTxs = true;
            });
            registeredCards.forEach(c => {
                if (c && c.name) accSet.add(c.name.trim());
            });
            if (hasGenericTxs) {
                accSet.add('');
            }

            Array.from(accSet).forEach(cardName => {
                const cardAccumTxs = accumTxs.filter(t => {
                    const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
                    if (cardName === '') {
                        return !m;
                    }
                    return m && normalizeString(m[1]) === normalizeString(cardName);
                });
                const cardPayments = cardAccumTxs.filter(t => t.category === 'Pagamento de Fatura' || t.type === 'income');
                const cardExpenses = cardAccumTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura');
                const cardOwes = cardExpenses.reduce((s, t) => s + t.amount, 0) - cardPayments.reduce((s, t) => s + t.amount, 0);
                
                if (cardOwes !== 0 || cardExpenses.length > 0) {
                    cardBalances.push({ name: cardName || 'Outros / Sem Cartão', owes: cardOwes });
                }
            });

            if (cardBalances.length > 0) {
                breakdownEl.style.display = 'block';
                breakdownEl.innerHTML = `
                    <div style="font-size: 0.75rem; text-align: left; margin-bottom: 0.5rem; color: var(--text-secondary); text-transform: uppercase; font-weight: bold; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 0.5rem; margin-top: 0.5rem;">
                        Detalhamento por Cartão:
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 0.4rem;">
                        ${cardBalances.map(cb => `
                            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.85rem; padding: 0.35rem 0.6rem; background: rgba(0,0,0,0.15); border-radius: 8px; border: 1px solid rgba(255,255,255,0.02);">
                                <span style="color: var(--text-primary); font-weight: 500;">💳 ${cb.name}</span>
                                <span style="font-weight: bold; color: ${cb.owes > 0 ? 'var(--accent-red)' : 'var(--accent-green)'}">
                                    ${cb.owes > 0 ? '- ' : '+ '}${formatCurrency(Math.abs(cb.owes))}
                                </span>
                            </div>
                        `).join('')}
                    </div>
                `;
            } else {
                breakdownEl.style.display = 'none';
                breakdownEl.innerHTML = '';
            }
        }
    }

    const btnPay = document.getElementById('btn-pay-invoice');
    if (btnPay) {
        btnPay.onclick = () => {
            // valor a pagar = fatura em aberto do mês escolhido (já com pagamentos abatidos)
            const amt = Math.max(0, abertoFatura || owes);
            if (amt === 0) {
                if (!confirm('A fatura até este mês já está paga ou zerada. Deseja registrar um pagamento avulso/adicional mesmo assim?')) {
                    return;
                }
            }
            openMultiPayModal(amt, allCardTxs, accumTxs, currentCardFilter);
        };
    }

    const btnImportInvoice = document.getElementById('btn-import-invoice');
    if (btnImportInvoice) {
        btnImportInvoice.onclick = () => {
            openImportForCard(currentCardFilter);
        };
    }

    renderInvoicePanel().catch(err => console.warn('painel de faturas:', err));

    // Atualiza gráficos exclusivos do Cartão de Crédito
    const cardCategories = {};
    filteredMonthTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura').forEach(t => {
        cardCategories[t.category] = (cardCategories[t.category] || 0) + t.amount;
    });
    updateCardCategoryChart(cardCategories);
    updateCardInvoiceTrendChart(allCardTxs, cardMonth, cardYear);

    // Renderiza lista de transações do cartão
    const container = document.getElementById('card-transactions');
    if (filteredMonthTxs.length === 0) {
        container.innerHTML = '<p class="label" style="text-align:center;padding:2rem">Nenhum lançamento de cartão neste mês.</p>';
        lucide.createIcons();
        renderInvoicePanel().catch(err => console.warn('painel de faturas:', err));
        return;
    }

    const sorted = [...filteredMonthTxs].sort((a, b) => new Date(b.date) - new Date(a.date));
    container.innerHTML = sorted.map(t => {
        let cleanDesc = (t.description || '').replace(/\s*\[imp:[^\]]+\]/gi, '').replace(' [VA]', '');
        
        let accountBadge = '';
        const accMatch = cleanDesc.match(/\[conta:\s*([^\]]+)\]/i);
        if (accMatch) {
            accountBadge = `<span class="label" style="font-size:0.6rem;background:var(--surface-border);color:var(--text-primary);padding:2px 6px;border-radius:4px;margin-left:5px"><i data-lucide="credit-card" style="width:10px;height:10px;display:inline-block;vertical-align:middle;margin-right:2px"></i>${accMatch[1]}</span>`;
            cleanDesc = cleanDesc.replace(/\s*\[conta:[^\]]+\]/gi, '');
        }

        const isPmt = t.type === 'income' || t.category === 'Pagamento de Fatura';

        // Buscar o nome de quem lançou
        const member = (familyMembers || []).find(m => m.email.toLowerCase() === (t.user_id || '').toLowerCase());
        const launcherName = member ? member.name : (t.user_id && t.user_id !== 'unknown' ? t.user_id.split('@')[0] : 'Sistema');

        return `
        <div class="transaction-item" data-id="${t.id}">
            <div class="t-main">
                <div class="t-icon" style="${isPmt ? 'background: rgba(74,222,128,0.15);' : ''}">
                    ${isPmt ? '<i data-lucide="check-circle" style="color:var(--accent-green);width:20px;height:20px;"></i>' : getCategoryIcon(t.category)}
                </div>
                <div class="t-info">
                    <span class="t-desc">
                        ${cleanDesc}
                        ${isPmt ? '<span class="label" style="font-size:0.6rem;background:linear-gradient(135deg,#4ade80,#22c55e);color:white;padding:2px 6px;border-radius:4px;margin-left:5px">PAGAMENTO</span>' : '<span class="label" style="font-size:0.6rem;background:linear-gradient(135deg,#818cf8,#6366f1);color:white;padding:2px 6px;border-radius:4px;margin-left:5px">COMPRA</span>'}
                        ${accountBadge}
                    </span>
                    <span class="t-meta">${new Date(t.date).toLocaleDateString('pt-BR')} · ${t.category} · Lançado por: ${launcherName}</span>
                </div>
            </div>
            <div class="t-amount ${isPmt ? 'income' : 'expense'}">
                ${isPmt ? '+ ' : '- '}${formatCurrency(t.amount)}
            </div>
            <div class="t-actions">
                <button class="btn-delete" data-delete="${t.id}"><i data-lucide="trash-2"></i></button>
            </div>
        </div>
        `;
    }).join('');
    lucide.createIcons();
    renderInvoicePanel().catch(err => console.warn('painel de faturas:', err));
}

// ============ MULTI-CARD PAYMENT ============
let _multiPayInvoiceTotal = 0;

async function openMultiPayModal(invoiceTotal, allCardTxs, accumTxs, activeCardFilter) {
    _multiPayInvoiceTotal = invoiceTotal;

    // Set invoice total display
    document.getElementById('mp-invoice-total').textContent = formatCurrency(invoiceTotal);
    document.getElementById('mp-remaining').textContent = formatCurrency(invoiceTotal);
    document.getElementById('mp-remaining').style.color = 'var(--accent-blue)';

    const dateInput = document.getElementById('mp-date');
    if (dateInput) dateInput.value = hojeISO();

    const master = await db.getMaster();
    const registeredCards = master && master.cards || [];
    const registeredAccounts = master && master.accounts ? master.accounts.map(a => typeof a === 'string' ? a : a.name).filter(Boolean) : [];

    // Preenche select de conta de débito (mp-bank-source)
    const bankSourceSelect = document.getElementById('mp-bank-source');
    if (bankSourceSelect) {
        if (registeredAccounts.length > 0) {
            bankSourceSelect.innerHTML = registeredAccounts.map(a => `<option value="${a}">🏦 ${a}</option>`).join('');
        } else {
            bankSourceSelect.innerHTML = '<option value="Conta Principal">🏦 Conta Principal</option>';
        }
    }
    const getCanonicalCardName = (name) => {
        const clean = name.trim();
        const found = registeredCards.find(c => c && c.name && normalizeString(c.name) === normalizeString(clean));
        return found ? found.name.trim() : clean;
    };

    // Detect card accounts from transaction descriptions
    const accSet = new Set();
    let hasGenericTxs = false;
    allCardTxs.forEach(t => {
        const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
        if (m) {
            accSet.add(getCanonicalCardName(m[1]));
        } else {
            hasGenericTxs = true;
        }
    });

    // Merge registered cards
    registeredCards.forEach(c => {
        if (c && c.name) accSet.add(c.name.trim());
    });

    if (hasGenericTxs) {
        accSet.add('');
    }

    const cardList = document.getElementById('mp-card-list');
    cardList.innerHTML = '';
    // Reset confirm button (pode ter sido desativado numa abertura anterior)
    const btnConfirmReset = document.getElementById('btn-confirm-multi-pay');
    if (btnConfirmReset) btnConfirmReset.disabled = false;

    // ---- Mesma conta do painel de faturas (fonte única) ----
    // Cada cartão deve exatamente o valor da FATURA DO CICLO ABERTO (já com pagamentos abatidos).
    const activeCardsForPay = await getActiveCards();
    const cardOfTxPay = (t) => {
        const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
        const name = m ? m[1].trim() : '';
        return activeCardsForPay.find(c => normalizeString(c.name) === normalizeString(name)) || null;
    };
    const payTxs = allCardTxs.filter(t => t.category === 'Pagamento de Fatura' || isCardTransaction(t, activeCardsForPay.map(c => c.name.toLowerCase().trim())));
    const payGroups = buildInvoices(payTxs, cardOfTxPay);
    const paySettled = settleInvoices(payGroups, activeCardsForPay.map(c => c.name));
    const cicloHojeKey = monthKey(new Date());
    const deveDoCartao = (nome) => {
        // soma o que está em aberto de todos os ciclos já fechados/abertos daquele cartão
        let total = 0;
        Object.keys(paySettled).forEach(k => {
            const g = payGroups[k];
            const t = (g && g.byCard && g.byCard[nome] && g.byCard[nome].total) || 0;
            if (!t) return;
            const st = paySettled[k];
            total += st ? st.aberto : t;
        });
        return total;
    };

    // If a specific card filter is active, show only that card pre-filled
    if (activeCardFilter) {
        const cardOwes = deveDoCartao(activeCardFilter);
        addMultiPayCardRow(cardList, activeCardFilter, cardOwes, invoiceTotal);


    } else if (accSet.size > 0) {
        // Show all cards with outstanding balances
        Array.from(accSet).sort().forEach(cardName => {
            const cardAccumTxs = accumTxs.filter(t => {
                const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
                if (cardName === '') {
                    return !m;
                }
                return m && normalizeString(m[1]) === normalizeString(cardName);
            });
            const cardOwes = deveDoCartao(cardName);

            // Exibe todos os cartões cadastrados/detectados (mesmo com saldo zerado) para permitir pagamentos
            addMultiPayCardRow(cardList, cardName, cardOwes, 0);
        });
    } else {
        // No specific cards detected, show a single generic row
        addMultiPayCardRow(cardList, '', 0, invoiceTotal);
    }

    // Wire "Add custom card" button
    const btnAddCustom = document.getElementById('mp-add-custom-card');
    btnAddCustom.onclick = () => {
        const name = prompt('Nome do cartão/conta:');
        if (name && name.trim()) {
            addMultiPayCardRow(cardList, name.trim(), 0, 0);
            updateMultiPayTotals();
            lucide.createIcons();
        }
    };

    // Wire confirm button
    const btnConfirm = document.getElementById('btn-confirm-multi-pay');
    btnConfirm.onclick = () => submitMultiPay();

    // Open modal
    document.getElementById('modal-multi-pay').classList.add('active');
    lucide.createIcons();
}

function addMultiPayCardRow(container, cardName, cardBalance, prefillAmount) {
    const row = document.createElement('div');
    row.className = 'mp-card-row';
    row.style.cssText = 'display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem; background: rgba(0,0,0,0.2); border-radius: 10px; border: 1px solid rgba(255,255,255,0.08);';

    const displayName = cardName || 'Dinheiro / Conta Geral';
    const balanceColor = cardBalance > 0 ? 'var(--accent-red)' : 'var(--accent-green)';
    const balanceText  = cardBalance > 0
        ? `Deve: ${formatCurrency(cardBalance)}`
        : `Quitado ✅`;

    row.innerHTML = `
        <label style="display: flex; align-items: center; gap: 0.5rem; flex: 1; cursor: pointer; min-width: 0;">
            <input type="checkbox" class="mp-card-check" data-card="${cardName}" ${prefillAmount > 0 ? 'checked' : ''}>
            <div style="flex: 1; min-width: 0;">
                <div style="font-size: 0.85rem; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 0.4rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                    <i data-lucide="credit-card" style="width:14px;height:14px;color:#818cf8;flex-shrink:0;"></i>
                    ${displayName}
                </div>
                ${`<div style="font-size: 0.7rem; color: ${balanceColor}; margin-top: 2px;">${balanceText}</div>`}
            </div>
        </label>
        <div style="width: 120px; flex-shrink: 0;">
            <input type="number" class="mp-card-amount" data-card="${cardName}" 
                   placeholder="R$ 0,00" step="0.01" min="0"
                   value="${prefillAmount > 0 ? prefillAmount.toFixed(2) : ''}"
                   style="width: 100%; padding: 0.4rem 0.5rem; font-size: 0.85rem; border: 1px solid rgba(255,255,255,0.2); border-radius: 6px; background: rgba(0,0,0,0.3); color: white; text-align: right;">
        </div>
        <button class="mp-remove-card" style="background: none; border: none; color: var(--accent-red); cursor: pointer; padding: 4px; opacity: 0.6;" title="Remover">
            <i data-lucide="x-circle" style="width:18px;height:18px;"></i>
        </button>
    `;

    // Auto-check when typing amount
    const amountInput = row.querySelector('.mp-card-amount');
    const checkbox = row.querySelector('.mp-card-check');

    amountInput.addEventListener('input', () => {
        const val = parseFloat(amountInput.value);
        checkbox.checked = val > 0;
        updateMultiPayTotals();
    });

    checkbox.addEventListener('change', () => {
        if (!checkbox.checked) {
            amountInput.value = '';
        } else {
            const val = parseFloat(amountInput.value);
            if (isNaN(val) || val <= 0) {
                amountInput.value = cardBalance > 0 ? cardBalance.toFixed(2) : '';
            }
        }
        updateMultiPayTotals();
    });

    // Remove button
    row.querySelector('.mp-remove-card').addEventListener('click', () => {
        row.remove();
        updateMultiPayTotals();
    });

    container.appendChild(row);
}

function updateMultiPayTotals() {
    const inputs = document.querySelectorAll('#mp-card-list .mp-card-amount');
    let totalPaying = 0;
    inputs.forEach(input => {
        const val = parseFloat(input.value);
        if (!isNaN(val) && val > 0) totalPaying += val;
    });

    const remaining = Math.max(0, _multiPayInvoiceTotal - totalPaying);
    const remainingEl = document.getElementById('mp-remaining');
    remainingEl.textContent = formatCurrency(remaining);

    if (remaining === 0 && totalPaying > 0) {
        remainingEl.style.color = 'var(--accent-green)';
    } else if (totalPaying > _multiPayInvoiceTotal) {
        remainingEl.style.color = 'var(--accent-red)';
        remainingEl.textContent = formatCurrency(remaining) + ' (excede!)';
    } else {
        remainingEl.style.color = 'var(--accent-blue)';
    }
}

async function submitMultiPay() {
    const dateInput = document.getElementById('mp-date');
    const paymentDateVal = dateInput ? dateInput.value : '';
    if (!paymentDateVal) {
        alert('Por favor, informe a data do pagamento.');
        return;
    }
    const paymentDate = new Date(paymentDateVal + 'T12:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const checkDate = new Date(paymentDate);
    checkDate.setHours(0, 0, 0, 0);

    if (checkDate < today) {
        if (!confirm('⚠️ A data do pagamento é retroativa. Deseja continuar mesmo assim?')) {
            return;
        }
    }

    const rows = document.querySelectorAll('#mp-card-list .mp-card-row');
    const payments = [];

    rows.forEach(row => {
        const checkbox = row.querySelector('.mp-card-check');
        const amountInput = row.querySelector('.mp-card-amount');
        const cardName = amountInput.dataset.card;
        const amount = parseFloat(amountInput.value);

        if (checkbox.checked && !isNaN(amount) && amount > 0) {
            payments.push({ cardName, amount });
        }
    });

    if (payments.length === 0) {
        alert('Informe o valor de pagamento em pelo menos um cartão.');
        return;
    }

    const totalPaying = payments.reduce((s, p) => s + p.amount, 0);
    if (totalPaying > _multiPayInvoiceTotal * 1.001) { // small tolerance for float
        if (!confirm(`⚠️ O total dos pagamentos (${formatCurrency(totalPaying)}) excede a fatura em aberto (${formatCurrency(_multiPayInvoiceTotal)}).\nDeseja continuar mesmo assim?`)) {
            return;
        }
    }

    const btn = document.getElementById('btn-confirm-multi-pay');
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader" class="spin"></i> Salvando...';
    lucide.createIcons();

    try {
        const bankSourceEl = document.getElementById('mp-bank-source');
        const bankSource = bankSourceEl ? bankSourceEl.value : '';

        // Create one transaction per card payment
        const txList = payments.map(p => {
            let desc = 'Pagamento de Fatura';
            if (p.cardName) desc += ` [Conta: ${p.cardName}]`;
            if (bankSource) desc += ` [Origem: ${bankSource}]`;
            return {
                date: paymentDate.toISOString(),
                description: desc,
                amount: p.amount,
                type: 'expense',
                category: 'Pagamento de Fatura'
            };
        });

        if (txList.length === 1) {
            await db.addTransaction(txList[0]);
        } else {
            await db.addTransactionBatch(txList);
        }

        // Close modal and refresh
        document.getElementById('modal-multi-pay').classList.remove('active');
        await renderCardView();
        await renderDashboard();

        const remaining = _multiPayInvoiceTotal - totalPaying;
        if (remaining > 0) {
            alert(`✅ Pagamento parcial registrado!\n\n${payments.length} pagamento(s) totalizando ${formatCurrency(totalPaying)}.\nRestam ${formatCurrency(remaining)} na fatura.`);
        } else {
            alert(`✅ Fatura paga com sucesso!\n\n${payments.length} pagamento(s) totalizando ${formatCurrency(totalPaying)}.`);
        }
    } catch (error) {
        console.error('Erro ao salvar pagamentos:', error);
        alert('Erro ao salvar os pagamentos: ' + (error.message || error));
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="check-circle" style="width:18px;height:18px;"></i> Confirmar Pagamentos';
        lucide.createIcons();
    }
}

// ============ GERENCIAMENTO DE CONTAS E CARTÕES ============
async function renderBankAccountsModal() {
    const listEl = document.getElementById('bank-accounts-list');
    if (!listEl) return;

    const [allTxs, masterConfig] = await Promise.all([
        db.getTransactions(),
        db.getMaster()
    ]);

    const registeredAccounts = masterConfig && masterConfig.accounts ? masterConfig.accounts.map(a => typeof a === 'string' ? a : a.name).filter(Boolean) : [];
    
    // Contas encontradas nas transações
    const txAccounts = new Set();
    const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
    allTxs.forEach(t => {
        const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
        if (m) {
            const acc = m[1].trim();
            if (acc && !acc.startsWith('[') && !isCardTransaction(t, cardNames)) {
                txAccounts.add(acc);
            }
        }
    });

    const combined = new Set([...registeredAccounts, ...txAccounts]);
    if (combined.size === 0) {
        combined.add('Conta Principal');
    }

    const sortedAccounts = Array.from(combined).sort();
    const dreams = masterConfig && masterConfig.savingsGoals ? masterConfig.savingsGoals : [];
    const { bankSavings } = computeSavingsByBank(allTxs, dreams, sortedAccounts);

    // Helper para identificar gastos que não afetam o saldo dinheiro (Cartão e espelhos internos de poupança)
    const isExcludedFromCash = (t) => {
        if (t.category === 'Pagamento de Fatura') return false;
        if (isInternalSavingsMirrorTx(t)) return true;
        return isCardTransaction(t, cardNames);
    };
    const isVale = (t) => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));

    listEl.innerHTML = sortedAccounts.map(accName => {
        // Calcula o saldo desta conta específica
        const accTxs = allTxs.filter(t => {
            if (isVale(t) || isExcludedFromCash(t)) return false;
            const desc = t.description || '';
            const m = desc.match(/\[conta:\s*([^\]]+)\]/i);
            const mOrigem = desc.match(/\[origem:\s*([^\]]+)\]/i);
            
            if (mOrigem && mOrigem[1].trim().toLowerCase() === accName.toLowerCase()) return true;
            if (m) {
                const tag = m[1].trim().toLowerCase();
                if (tag === accName.toLowerCase()) return true;
                // Se a tag é de um cartão (ex: Pagamento de Fatura [Conta: Banco do Brasil])
                // ou conta não cadastrada, o dinheiro saiu da primeira conta cadastrada
                if (cardNames.includes(tag) || !sortedAccounts.map(a => a.toLowerCase()).includes(tag)) {
                    return accName === sortedAccounts[0];
                }
                return false;
            }
            // Lançamentos sem tag caem na primeira conta ou Conta Principal
            return accName === 'Conta Principal' || accName === sortedAccounts[0];
        });

        const income = accTxs.filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s, t) => s + t.amount, 0);
        const expense = accTxs.filter(t => (t.type === 'expense' && t.category !== 'Pagamento de Fatura') || t.category === 'Pagamento de Fatura').reduce((s, t) => s + t.amount, 0);
        const bal = income - expense;
        const savBal = bankSavings[accName] || 0;

        const isCustom = registeredAccounts.includes(accName);

        return `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.65rem 0.85rem; background: rgba(0,0,0,0.25); border-radius: 10px; border: 1px solid var(--border-glass);">
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                    <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(59,130,246,0.15); display: flex; align-items: center; justify-content: center; color: var(--accent-blue);">
                        <i data-lucide="landmark" style="width: 16px; height: 16px;"></i>
                    </div>
                    <div>
                        <div style="font-weight: 600; font-size: 0.9rem; color: #fff;">${accName}</div>
                        <div style="font-size: 0.7rem; color: var(--text-secondary);">${accTxs.length} lançamento(s)</div>
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.75rem;">
                    <div style="text-align: right;">
                        <div style="font-weight: 700; font-size: 0.95rem; color: ${bal >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'}">
                            ${formatCurrency(bal)}
                        </div>
                        <div style="font-size: 0.72rem; font-weight: 600; color: ${savBal > 0 ? '#c084fc' : 'var(--text-muted)'};">
                            Reserva: ${formatCurrency(savBal)}
                        </div>
                    </div>
                    ${isCustom ? `
                        <button class="btn-delete-bank-account" data-acc="${accName}" style="background: none; border: none; color: var(--accent-red); cursor: pointer; padding: 4px; opacity: 0.6;" title="Remover conta">
                            <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');

    // Wire delete buttons
    listEl.querySelectorAll('.btn-delete-bank-account').forEach(btn => {
        btn.onclick = async () => {
            const accName = btn.dataset.acc;
            if (confirm(`Remover a conta "${accName}"? (Lançamentos anteriores não serão apagados)`)) {
                await db.deleteAccount(accName);
                await renderBankAccountsModal();
                await populateCardsAndAccountsOptions();
                await renderDashboard();
            }
        };
    });

    // Wire reassign account button
    const btnReassign = document.getElementById('btn-reassign-account');
    if (btnReassign) {
        btnReassign.onclick = async () => {
            if (sortedAccounts.length < 2) {
                alert('É necessário ter ao menos duas contas para migrar lançamentos.');
                return;
            }
            let msgSource = 'Escolha o número da conta de ORIGEM dos lançamentos:\n';
            sortedAccounts.forEach((acc, i) => msgSource += `${i + 1} - ${acc}\n`);
            const srcChoice = prompt(msgSource);
            if (srcChoice === null) return;
            const srcIdx = parseInt(srcChoice, 10) - 1;
            if (srcIdx < 0 || srcIdx >= sortedAccounts.length) {
                alert('Conta de origem inválida.');
                return;
            }
            const sourceAcc = sortedAccounts[srcIdx];

            let msgTarget = `Migrar lançamentos de "${sourceAcc}" para qual conta? Escolha o número:\n`;
            sortedAccounts.forEach((acc, i) => {
                if (i !== srcIdx) msgTarget += `${i + 1} - ${acc}\n`;
            });
            const tgtChoice = prompt(msgTarget);
            if (tgtChoice === null) return;
            const tgtIdx = parseInt(tgtChoice, 10) - 1;
            if (tgtIdx < 0 || tgtIdx >= sortedAccounts.length || tgtIdx === srcIdx) {
                alert('Conta de destino inválida.');
                return;
            }
            const targetAcc = sortedAccounts[tgtIdx];

            if (!confirm(`Deseja realmente transferir o vínculo dos lançamentos da conta "${sourceAcc}" para a conta "${targetAcc}"?`)) {
                return;
            }

            // Migrar os lançamentos associados a sourceAcc
            const txsToMigrate = allTxs.filter(t => {
                if (isVale(t) || isExcludedFromCash(t)) return false;
                const desc = t.description || '';
                const m = desc.match(/\[conta:\s*([^\]]+)\]/i);
                if (m) return m[1].trim().toLowerCase() === sourceAcc.toLowerCase();
                return sourceAcc === sortedAccounts[0];
            });

            btnReassign.disabled = true;
            btnReassign.textContent = 'Migrando...';
            try {
                for (const tx of txsToMigrate) {
                    let cleanDesc = (tx.description || '').replace(/\s*\[conta:[^\]]+\]/gi, '').trim();
                    cleanDesc = `${cleanDesc} [conta: ${targetAcc}]`;
                    await db.updateTransaction(tx.id, { description: cleanDesc });
                }
                alert(`${txsToMigrate.length} lançamento(s) transferidos com sucesso para "${targetAcc}"!`);
                await renderBankAccountsModal();
                await renderDashboard();
            } catch (err) {
                console.error('Erro ao migrar lançamentos:', err);
                alert('Erro ao migrar lançamentos: ' + err.message);
            } finally {
                btnReassign.disabled = false;
                btnReassign.innerHTML = '<i data-lucide="arrow-left-right" style="width: 12px; height: 12px;"></i> Migrar Lançamentos';
                lucide.createIcons();
            }
        };
    }

    lucide.createIcons();
}

/**
 * Editor de cartão em modal: fechamento, vencimento e limite no MESMO formulário.
 * Substitui os três "prompt" em sequência, que confundiam e não deixavam corrigir.
 */
function openCardEditor(card) {
    const existente = document.getElementById('modal-card-editor');
    if (existente) existente.remove();

    const isNew = !card || !card.name;
    const nome = (card && card.name) || '';
    const box = document.createElement('div');
    box.id = 'modal-card-editor';
    box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;z-index:100000;padding:1rem;';
    box.innerHTML = `
        <div style="background:#151a2d;border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:1.25rem;width:100%;max-width:420px;box-shadow:0 20px 60px rgba(0,0,0,.6)">
            <h3 style="margin:0 0 .25rem;font-size:1.05rem;color:#fff">${isNew ? 'Cadastrar cartão' : 'Editar cartão'}</h3>
            <p style="margin:0 0 1rem;font-size:.78rem;color:#94a3b8">Fechamento, vencimento e limite do cartão.</p>

            <label style="display:block;font-size:.75rem;color:#94a3b8;margin-bottom:.25rem">Nome do cartão</label>
            <input id="ce-name" type="text" value="${nome}" placeholder="ex: Nubank, Banco do Brasil" style="width:100%;box-sizing:border-box;padding:.6rem;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.15);color:#fff;border-radius:8px;font-size:.9rem;margin-bottom:.85rem">

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:.6rem;margin-bottom:.85rem">
                <div>
                    <label style="display:block;font-size:.75rem;color:#94a3b8;margin-bottom:.25rem">Fecha dia</label>
                    <input id="ce-closing" type="number" min="1" max="31" value="${card && card.closingDay ? card.closingDay : 5}" style="width:100%;box-sizing:border-box;padding:.6rem;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.15);color:#fff;border-radius:8px;font-size:.9rem">
                </div>
                <div>
                    <label style="display:block;font-size:.75rem;color:#94a3b8;margin-bottom:.25rem">Vence dia</label>
                    <input id="ce-due" type="number" min="1" max="31" value="${card && card.dueDay ? card.dueDay : 12}" style="width:100%;box-sizing:border-box;padding:.6rem;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.15);color:#fff;border-radius:8px;font-size:.9rem">
                </div>
            </div>

            <label style="display:block;font-size:.75rem;color:#94a3b8;margin-bottom:.25rem">Limite do cartão (R$)</label>
            <input id="ce-limit" type="text" inputmode="decimal" value="${card && card.limit ? card.limit : ''}" placeholder="ex: 3500,00" style="width:100%;box-sizing:border-box;padding:.6rem;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.15);color:#fff;border-radius:8px;font-size:.9rem;margin-bottom:1rem">

            <div id="ce-erro" style="display:none;font-size:.75rem;color:#f87171;margin-bottom:.6rem"></div>

            <div style="display:flex;gap:.5rem;justify-content:flex-end">
                <button id="ce-cancel" style="padding:.55rem 1rem;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:transparent;color:#cbd5e1;cursor:pointer;font-size:.85rem">Cancelar</button>
                <button id="ce-save" style="padding:.55rem 1.1rem;border-radius:8px;border:none;background:linear-gradient(135deg,#6366f1,#4f46e5);color:#fff;cursor:pointer;font-size:.85rem;font-weight:600">Salvar</button>
            </div>
        </div>`;
    document.body.appendChild(box);

    const fechar = () => box.remove();
    box.querySelector('#ce-cancel').onclick = fechar;
    box.addEventListener('click', (e) => { if (e.target === box) fechar(); });

    const erroEl = box.querySelector('#ce-erro');
    box.querySelector('#ce-save').onclick = async () => {
        const name = box.querySelector('#ce-name').value.trim();
        const closingDay = parseInt(box.querySelector('#ce-closing').value, 10);
        const dueDay = parseInt(box.querySelector('#ce-due').value, 10);
        const limitRaw = box.querySelector('#ce-limit').value;
        const limit = parseFloat(String(limitRaw).replace(/[.\s]/g, '').replace(',', '.')) || 0;

        const mostrarErro = (msg) => { erroEl.textContent = msg; erroEl.style.display = 'block'; };

        if (!name) return mostrarErro('Informe o nome do cartão.');
        if (!(closingDay >= 1 && closingDay <= 31)) return mostrarErro('Dia de fechamento deve ser de 1 a 31.');
        if (!(dueDay >= 1 && dueDay <= 31)) return mostrarErro('Dia de vencimento deve ser de 1 a 31.');
        if (limit < 0) return mostrarErro('O limite não pode ser negativo.');

        const btn = box.querySelector('#ce-save');
        btn.disabled = true;
        btn.textContent = 'Salvando...';
        try {
            const cards = await db.getCards(true);
            const existenteCard = cards.find(c => c && normalizeString(c.name) === normalizeString(name));
            if (existenteCard) {
                await db.updateCard({ id: existenteCard.id, name: existenteCard.name, closingDay, dueDay, limit });
            } else {
                await db.addCard({ name, closingDay, dueDay, limit });
            }
            fechar();
            await renderCreditCardsConfigModal();
            await renderInvoicePanel().catch(() => {});
            await populateCardsAndAccountsOptions().catch(() => {});
        } catch (err) {
            console.error('Erro ao salvar cartão:', err);
            mostrarErro('Não foi possível salvar: ' + (err.message || err));
            btn.disabled = false;
            btn.textContent = 'Salvar';
        }
    };

    const first = box.querySelector('#ce-name');
    if (first) { first.focus(); first.select(); }
}

async function renderCreditCardsConfigModal() {
    const listEl = document.getElementById('credit-cards-config-list');
    if (!listEl) return;

    const cards = await getActiveCards(true);

    if (cards.length === 0) {
        listEl.innerHTML = '<p class="label" style="text-align:center; padding: 1rem;">Nenhum cartão cadastrado ainda. Use o formulário acima para adicionar seu primeiro cartão!</p>';
        return;
    }

    listEl.innerHTML = cards.map(c => `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.75rem; background: rgba(0,0,0,0.25); border-radius: 10px; border: 1px solid var(--border-glass);">
            <div style="display: flex; align-items: center; gap: 0.6rem;">
                <div style="width: 36px; height: 36px; border-radius: 8px; background: rgba(99,102,241,0.2); display: flex; align-items: center; justify-content: center; color: #818cf8;">
                    <i data-lucide="credit-card" style="width: 18px; height: 18px;"></i>
                </div>
                <div>
                    <div style="font-weight: 700; font-size: 0.92rem; color: #fff;">${c.name}</div>
                    <div style="font-size: 0.72rem; color: var(--text-secondary); display: flex; gap: 0.6rem; margin-top: 2px; flex-wrap: wrap;">
                        <span>🔒 Fecha dia: <strong style="color: #cbd5e1;">${c.closingDay || 5}</strong></span>
                        <span>💳 Vence dia: <strong style="color: #cbd5e1;">${c.dueDay || 12}</strong></span>
                        <span>💰 Limite: <strong style="color: #cbd5e1;">${c.limit > 0 ? formatCurrency(c.limit) : 'não definido'}</strong></span>
                    </div>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 0.4rem;">
                <button class="btn-edit-card-config" data-card-id="${c.id}" data-card-name="${c.name}" data-closing="${c.closingDay || 5}" data-due="${c.dueDay || 12}" data-limit="${c.limit || 0}" style="background: rgba(59,130,246,0.15); border: 1px solid rgba(59,130,246,0.3); color: #60a5fa; cursor: pointer; padding: 5px 8px; border-radius: 6px; font-size: 0.72rem; display: flex; align-items: center; gap: 3px;" title="Editar fechamento, vencimento e limite">
                    <i data-lucide="edit-3" style="width: 13px; height: 13px;"></i> Editar
                </button>
                <button class="btn-delete-card-config" data-card-id="${c.id}" data-card-name="${c.name}" style="background: none; border: none; color: var(--accent-red); cursor: pointer; padding: 4px; opacity: 0.7;" title="Excluir Cartão">
                    <i data-lucide="trash-2" style="width: 16px; height: 16px;"></i>
                </button>
            </div>
        </div>
    `).join('');

    listEl.querySelectorAll('.btn-edit-card-config').forEach(btn => {
        btn.onclick = async () => {
            const cardId = btn.dataset.cardId;
            const cardName = btn.dataset.cardName;
            const curClosing = btn.dataset.closing;
            const curDue = btn.dataset.due;
            const curLimit = btn.dataset.limit;

            openCardEditor({ id: cardId, name: cardName, closingDay: curClosing, dueDay: curDue, limit: curLimit });
            await populateCardsAndAccountsOptions();
            await renderCardView();
            await renderDashboard();
        };
    });

    listEl.querySelectorAll('.btn-delete-card-config').forEach(btn => {
        btn.onclick = async () => {
            const cardId = btn.dataset.cardId;
            const cardName = btn.dataset.cardName;
            if (confirm(`Excluir DEFINITIVAMENTE o cartão "${cardName}"?\n\nEle sai das configurações e das listas de cartões.`)) {
                // Por segurança o histórico NUNCA é apagado junto com o cartão.
                const apagarTxs = false;
                try {
                    await db.deleteCard(cardId, cardName);
                    await db.purgeDeletedCard(cardName);
                    let removed = 0;
                    if (apagarTxs) {
                        const all = await db.getTransactions(true);
                        const target = String(cardName || '').toLowerCase().trim();
                        const mine = all.filter(t => {
                            const m = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
                            return m && m[1].trim().toLowerCase() === target;
                        });
                        for (const t of mine) {
                            try { await db.deleteTransaction(t.id); removed++; } catch (e) { console.warn('deleteTransaction', e); }
                        }
                    }
                    await renderCreditCardsConfigModal();
                    await populateCardsAndAccountsOptions();
                    await renderCardView();
                    await renderDashboard();
                    alert(`🗑️ Cartão "${cardName}" excluído das listas.\nSeus lançamentos continuam salvos no histórico.`);
                } catch (err) {
                    console.error('Erro ao excluir cartão:', err);
                    alert('Não foi possível excluir o cartão: ' + (err.message || err));
                }
            }
        };
    });

    lucide.createIcons();
}

function setupBankAccountsAndCardsManagement() {
    // Botão no Header para Contas
    const btnHeaderAccounts = document.getElementById('btn-header-accounts');
    const modalAccounts = document.getElementById('modal-manage-accounts');
    if (btnHeaderAccounts && modalAccounts) {
        btnHeaderAccounts.onclick = async () => {
            modalAccounts.classList.add('active');
            await renderBankAccountsModal();
        };
    }

    // Clique no Card Saldo em Contas do Dashboard
    const cardAccountsClick = document.getElementById('card-clickable-accounts');
    if (cardAccountsClick && modalAccounts) {
        cardAccountsClick.onclick = async () => {
            modalAccounts.classList.add('active');
            await renderBankAccountsModal();
        };
    }

    // Formulário de Adicionar Conta Bancária
    const formAddAccount = document.getElementById('form-add-bank-account');
    if (formAddAccount) {
        formAddAccount.onsubmit = async (e) => {
            e.preventDefault();
            const input = document.getElementById('new-bank-account-name');
            const name = input ? input.value.trim() : '';
            if (name) {
                await db.addAccount(name);
                input.value = '';
                await renderBankAccountsModal();
                await populateCardsAndAccountsOptions();
                await renderDashboard();
            }
        };
    }

    // Botão de Gerenciar Cartões
    const btnManageCards = document.getElementById('btn-manage-cards');
    const modalManageCards = document.getElementById('modal-manage-cards');
    if (btnManageCards && modalManageCards) {
        btnManageCards.onclick = async () => {
            modalManageCards.classList.add('active');
            await renderCreditCardsConfigModal();
        };
    }

    // Formulário de Adicionar Cartão com Fechamento e Vencimento
    const formAddCard = document.getElementById('form-add-credit-card');
    if (formAddCard) {
        formAddCard.onsubmit = async (e) => {
            e.preventDefault();
            const nameEl = document.getElementById('new-card-input-name');
            const closingEl = document.getElementById('new-card-input-closing');
            const dueEl = document.getElementById('new-card-input-due');
            const limitEl = document.getElementById('new-card-input-limit');

            const name = nameEl ? nameEl.value.trim() : '';
            const closingDay = closingEl ? parseInt(closingEl.value, 10) : 5;
            const dueDay = dueEl ? parseInt(dueEl.value, 10) : 12;
            const limit = limitEl ? (parseFloat(String(limitEl.value).replace(/[.\s]/g, '').replace(',', '.')) || 0) : 0;

            if (name) {
                await db.addCard({
                    name: name,
                    closingDay: closingDay,
                    dueDay: dueDay,
                    limit: limit
                });
                nameEl.value = '';
                if (limitEl) limitEl.value = '';
                await renderCreditCardsConfigModal();
                await populateCardsAndAccountsOptions();
                await renderCardView();
                await renderDashboard();
            }
        };
    }
}

const CATEGORIES = {
    expense: [
        'Moradia',
        'Aluguel',
        'Condomínio',
        'Alimentação',
        'Supermercado',
        'Feira / Hortifruti',
        'Restaurante / Lanchonete',
        'Delivery / iFood',
        'Padaria / Café',
        'Transporte',
        'Combustível',
        'Estacionamento',
        'Transporte Público / Uber',
        'Manutenção do Veículo',
        'Saúde',
        'Farmácia / Remédios',
        'Médico / Consulta',
        'Plano de Saúde',
        'Exames / Laboratório',
        'Academia / Esportes',
        'Educação',
        'Escola / Faculdade',
        'Cursos / Assinaturas Educativas',
        'Material Escolar',
        'Vestuário',
        'Roupas e Acessórios',
        'Calçados',
        'Lazer',
        'Cinema / Streaming',
        'Viagem / Turismo',
        'Eventos / Shows',
        'Brinquedos / Hobbies',
        'Pets',
        'Ração e Petshop',
        'Veterinário',
        'Cuidados Pessoais',
        'Salão / Barbearia',
        'Cosméticos / Higiene',
        'Água',
        'Luz / Energia',
        'Gás',
        'Internet / Telefone',
        'Celular / Plano Móvel',
        'Impostos e Taxas',
        'IPTU / IPVA',
        'Manutenção Residencial',
        'Compras Online',
        'Assinaturas / Serviços',
        'Cartão de Crédito',
        'Pagamento de Fatura',
        'Investimento/Poupança',
        'Presentes e Doações',
        'Empréstimo / Financiamento',
        'Outros'
    ],
    income: ['Salário', 'Vale Alimentação', 'Freelance / Extra', 'Aluguel Recebido', 'Resgate de Investimento', 'Benefício / Auxílio', 'Pensão / Mesada', 'Outros']
};

function updateCategoryOptionsForm(selectId, type) {
    const select = document.getElementById(selectId);
    if (!select) return;
    const options = CATEGORIES[type] || [];
    select.innerHTML = options.map(cat => `<option value="${cat}">${cat}</option>`).join('');
    // Also update chip selector if this is the main t-category field
    if (selectId === 't-category') {
        renderCategoryChips(options, options[0]);
    }
}

// Category icon map for chips
const CAT_ICONS = {
    'Moradia': '🏠', 'Aluguel': '🏠', 'Condomínio': '🏢',
    'Alimentação': '🍽️', 'Supermercado': '🛒', 'Feira / Hortifruti': '🥦',
    'Restaurante / Lanchonete': '🍔', 'Delivery / iFood': '🛵', 'Padaria / Café': '☕',
    'Transporte': '🚗', 'Combustível': '⛽', 'Estacionamento': '🅿️',
    'Transporte Público / Uber': '🚌', 'Manutenção do Veículo': '🔧',
    'Saúde': '💊', 'Farmácia / Remédios': '💊', 'Médico / Consulta': '🏥',
    'Plano de Saúde': '🏥', 'Exames / Laboratório': '🧪', 'Academia / Esportes': '🏋️',
    'Educação': '📚', 'Escola / Faculdade': '🎓', 'Cursos / Assinaturas Educativas': '📖',
    'Material Escolar': '✏️', 'Vestuário': '👗', 'Roupas e Acessórios': '👕', 'Calçados': '👟',
    'Lazer': '🎉', 'Cinema / Streaming': '🎬', 'Viagem / Turismo': '✈️',
    'Eventos / Shows': '🎵', 'Brinquedos / Hobbies': '🎮',
    'Pets': '🐾', 'Ração e Petshop': '🐾', 'Veterinário': '🐾',
    'Cuidados Pessoais': '💅', 'Salão / Barbearia': '💈', 'Cosméticos / Higiene': '🧴',
    'Água': '💧', 'Luz / Energia': '⚡', 'Gás': '🔥',
    'Internet / Telefone': '📡', 'Celular / Plano Móvel': '📱',
    'Impostos e Taxas': '📄', 'IPTU / IPVA': '📋',
    'Manutenção Residencial': '🔨', 'Compras Online': '📦',
    'Assinaturas / Serviços': '🔁', 'Cartão de Crédito': '💳',
    'Pagamento de Fatura': '💳', 'Investimento/Poupança': '📈',
    'Presentes e Doações': '🎁', 'Empréstimo / Financiamento': '🏦',
    'Salário': '💰', 'Vale Alimentação': '🍽️', 'Freelance / Extra': '💼',
    'Aluguel Recebido': '🏠', 'Resgate de Investimento': '📈',
    'Benefício / Auxílio': '🤝', 'Pensão / Mesada': '💸',
    'Outros': '📌'
};

function renderCategoryChips(options, selectedCat) {
    const grid = document.getElementById('cat-chips-grid');
    const searchInput = document.getElementById('cat-chips-search');
    const select = document.getElementById('t-category');
    if (!grid) return;

    let currentSelected = selectedCat || options[0];

    function buildChips(filter) {
        const filtered = filter ? options.filter(o => o.toLowerCase().includes(filter.toLowerCase())) : options;
        grid.innerHTML = filtered.map(cat => {
            const icon = CAT_ICONS[cat] || '📌';
            const isSel = cat === currentSelected ? 'selected' : '';
            return `<div class="cat-chip ${isSel}" data-cat="${cat}">${icon} ${cat}</div>`;
        }).join('');
        // Wire chip clicks
        grid.querySelectorAll('.cat-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                currentSelected = chip.dataset.cat;
                // Sync hidden select
                if (select) select.value = currentSelected;
                // Re-render to update selection highlight
                buildChips(searchInput ? searchInput.value : '');
            });
        });
    }

    buildChips('');
    if (searchInput) {
        searchInput.oninput = (e) => buildChips(e.target.value);
    }
    // Sync initial value to select
    if (select && currentSelected) select.value = currentSelected;
}

async function populateCardsAndAccountsOptions() {
    const cardsSelect = document.getElementById('t-card-name');
    const accountsSelect = document.getElementById('t-account-name');
    if (!cardsSelect || !accountsSelect) return;

    const [cards, accounts, txs, master] = await Promise.all([
        db.getCards(true),
        db.getAccounts(true),
        db.getTransactions(),
        db.getMaster()
    ]);
    const savingsGoals = master && master.savingsGoals ? master.savingsGoals : [];

    // Extrai nomes de cartões/contas das transações passadas
    const cardsFromTxs = new Set();
    const accountsFromTxs = new Set();
    txs.forEach(t => {
        const desc = t.description || '';
        const match = desc.match(/\[conta:\s*([^\]]+)\]/i);
        if (match) {
            const name = match[1].trim();
            if (!name || name.startsWith('[')) return;
            if (/\[Cart[aã]o\]/i.test(desc)) {
                cardsFromTxs.add(name);
            } else {
                accountsFromTxs.add(name);
            }
        }
    });

    // Consolida cartões (respeitando cartões explicitamente excluídos)
    const deletedCardsSet = new Set(
        (master && master.deletedCardNames ? master.deletedCardNames : []).map(n => String(n).toLowerCase().trim())
    );
    const allCards = new Set();
    const activeForSelect = await getActiveCards();
    activeForSelect.forEach(c => { if (c && c.name) allCards.add(c.name.trim()); });
    cards.forEach(c => { if (c && c.name && !deletedCardsSet.has(c.name.toLowerCase().trim())) allCards.add(c.name.trim()); });
    // NÃO adicionar nomes soltos vindos dos lançamentos: isso enchia a lista com
    // "Nubanck", "nuback luis", cartões de outras pessoas, etc.
    
    // Consolida contas: só as CADASTRADAS (não inventar conta a partir de
    // nomes soltos nos lançamentos, que trazia cartões e nomes de terceiros)
    const allAccounts = new Set();
    accounts.forEach(a => { if (a) allAccounts.add(a.trim()); });

    // Remove cartões duplicados das contas
    allCards.forEach(c => allAccounts.delete(c));

    const sortedCards = Array.from(allCards).sort();
    const sortedAccounts = Array.from(allAccounts).sort();

    cardsSelect.innerHTML = sortedCards.map(c => `<option value="${c}">${c}</option>`).join('');
    accountsSelect.innerHTML = sortedAccounts.map(a => `<option value="${a}">${a}</option>`).join('');
    
    if (sortedCards.length === 0) {
        cardsSelect.innerHTML = `<option value="">Nenhum cartão cadastrado</option>`;
    }
    if (sortedAccounts.length === 0) {
        accountsSelect.innerHTML = `<option value="">Nenhuma conta cadastrada</option>`;
    }

    const importCardSelect = document.getElementById('import-card-select');
    if (importCardSelect) {
        let optionsHtml = '<option value="">— Nenhum (sem vincular cartão) —</option>';
        
        if (sortedCards.length > 0) {
            optionsHtml += '<optgroup label="💳 Cartões de Crédito">';
            optionsHtml += sortedCards.map(c => `<option value="${c}" data-is-card="true">💳 ${c}</option>`).join('');
            optionsHtml += '</optgroup>';
        }
        
        if (sortedAccounts.length > 0) {
            optionsHtml += '<optgroup label="🏦 Contas Correntes">';
            optionsHtml += sortedAccounts.map(a => `<option value="${a}" data-is-card="false">🏦 ${a}</option>`).join('');
            optionsHtml += '</optgroup>';
        }
        
        optionsHtml += '<option value="__new__">✏️ Outro / Novo cartão...</option>';
        importCardSelect.innerHTML = optionsHtml;
    }

    // Popula selects de Transferência / PIX (Origem e Destino)
    const transferSource = document.getElementById('transfer-source-account');
    const transferTarget = document.getElementById('transfer-target-account');
    if (transferSource && transferTarget) {
        const effectiveAccounts = sortedAccounts.length > 0 ? sortedAccounts : ['Conta Principal'];
        const accountsOpt = effectiveAccounts.map(a => `<option value="${a}">🏦 ${a}</option>`).join('');
        const reserveOpt = effectiveAccounts.map(a => `<option value="[Reserva: ${a}]">💰 Reserva / Poupança (${a})</option>`).join('');

        let sourceOpt = '<optgroup label="🏦 Contas Bancárias">' + accountsOpt + '</optgroup>';
        sourceOpt += '<optgroup label="💰 Resgatar da Reserva">' + reserveOpt + '</optgroup>';
        transferSource.innerHTML = sourceOpt;

        let targetOpt = '<optgroup label="🏦 Contas Bancárias">' + accountsOpt + '</optgroup>';
        targetOpt += '<optgroup label="💰 Poupança / Reserva por Banco">' + reserveOpt + '</optgroup>';
        if (savingsGoals.length > 0) {
            targetOpt += '<optgroup label="🎯 Sonhos / Caixinhas">' +
                savingsGoals.map(s => `<option value="[Poupança: ${s.name}]">🎯 ${s.name}${s.bank ? ' (' + s.bank + ')' : ''}</option>`).join('') +
                '</optgroup>';
        }
        transferTarget.innerHTML = targetOpt;
    }

    // Popular seletor de caixinha / reserva de poupança
    const savingsGoalSelect = document.getElementById('t-savings-goal');
    if (savingsGoalSelect) {
        let optHtml = '<option value="">🏦 Poupança / Reserva da conta selecionada acima</option>';
        if (savingsGoals.length > 0) {
            optHtml += savingsGoals.map(s =>
                `<option value="${s.name}">🎯 ${s.name}${s.bank ? ' — ' + s.bank : ''}</option>`
            ).join('');
        }
        savingsGoalSelect.innerHTML = optHtml;
    }
}

function setupTransactionForm() {
    const form = document.getElementById('transaction-form');
    if (!form) return;
    
    // Inicializar categorias (popula select + chips)
    updateCategoryOptionsForm('t-category', 'expense');

    const cardGroup = document.getElementById('card-selection-group');
    const accountGroup = document.getElementById('account-selection-group');
    const transferGroup = document.getElementById('transfer-selection-group');
    const savingsGoalGroup = document.getElementById('savings-goal-group');
    const instCheck = document.getElementById('t-installment-check');
    const instGroup = document.getElementById('t-installment-group');
    const instCount = document.getElementById('t-installment-count');
    const instPreview = document.getElementById('t-installment-preview');
    const amountInput = document.getElementById('t-amount');
    const catFormGroup = document.getElementById('t-category') ? document.getElementById('t-category').closest('.form-group') : null;
    const paymentMethodSelector = form.querySelector('.type-selector');
    const descInput = document.getElementById('t-desc');

    // Helper: mostrar/ocultar seletor de caixinha conforme categoria
    const checkSavingsGoalVisibility = () => {
        const catVal = document.getElementById('t-category') ? document.getElementById('t-category').value : '';
        if (savingsGoalGroup) {
            if (catVal === 'Investimento/Poupança' || catVal === 'Resgate de Investimento') {
                savingsGoalGroup.classList.remove('hidden');
            } else {
                savingsGoalGroup.classList.add('hidden');
            }
        }
    };

    // Ouvir mudança no select de categoria (fallback)
    const catSelect = document.getElementById('t-category');
    if (catSelect) {
        catSelect.addEventListener('change', checkSavingsGoalVisibility);
    }

    // Ouvir cliques nos chips de categoria
    document.addEventListener('click', (e) => {
        if (e.target.closest('#cat-chips-grid .cat-chip')) {
            setTimeout(checkSavingsGoalVisibility, 50);
        }
    });

    // Toggle entre PIX Interno (entre contas/poupança) e PIX Externo (outra pessoa)
    const radioDestTypes = form.querySelectorAll('input[name="transfer_dest_type"]');
    const targetInternalWrap = document.getElementById('transfer-target-internal-wrap');
    const targetExternalWrap = document.getElementById('transfer-target-external-wrap');
    if (radioDestTypes.length > 0) {
        radioDestTypes.forEach(r => {
            r.addEventListener('change', (e) => {
                if (e.target.value === 'external') {
                    if (targetInternalWrap) targetInternalWrap.classList.add('hidden');
                    if (targetExternalWrap) targetExternalWrap.classList.remove('hidden');
                } else {
                    if (targetInternalWrap) targetInternalWrap.classList.remove('hidden');
                    if (targetExternalWrap) targetExternalWrap.classList.add('hidden');
                }
            });
        });
    }

    // Listener para trocar categorias ao mudar tipo (expense, income, transfer)
    form.elements.type.forEach(radio => {
        radio.addEventListener('change', (e) => {
            const val = e.target.value;
            if (val === 'transfer') {
                if (transferGroup) transferGroup.classList.remove('hidden');
                if (cardGroup) cardGroup.classList.add('hidden');
                if (accountGroup) accountGroup.classList.add('hidden');
                if (paymentMethodSelector) paymentMethodSelector.classList.add('hidden');
                if (catFormGroup) catFormGroup.classList.add('hidden');
                if (descInput && (!descInput.value || descInput.value.trim() === '')) {
                    descInput.value = 'Transferência / PIX';
                }
            } else {
                if (transferGroup) transferGroup.classList.add('hidden');
                if (paymentMethodSelector) paymentMethodSelector.classList.remove('hidden');
                if (catFormGroup) catFormGroup.classList.remove('hidden');
                
                // Restaura visibilidade de acordo com payment_method selecionado
                const curPayMethod = form.elements.payment_method ? form.elements.payment_method.value : 'conta';
                if (curPayMethod === 'cartao') {
                    if (cardGroup) cardGroup.classList.remove('hidden');
                    if (accountGroup) accountGroup.classList.add('hidden');
                } else if (curPayMethod === 'conta') {
                    if (cardGroup) cardGroup.classList.add('hidden');
                    if (accountGroup) accountGroup.classList.remove('hidden');
                } else {
                    if (cardGroup) cardGroup.classList.add('hidden');
                    if (accountGroup) accountGroup.classList.add('hidden');
                }
                updateCategoryOptionsForm('t-category', val);
            }
        });
    });

    // Mostrar/ocultar campos dependendo do método de pagamento
    form.elements.payment_method.forEach(radio => {
        radio.addEventListener('change', (e) => {
            const val = e.target.value;
            if (val === 'cartao') {
                cardGroup.classList.remove('hidden');
                accountGroup.classList.add('hidden');
            } else if (val === 'conta') {
                cardGroup.classList.add('hidden');
                accountGroup.classList.remove('hidden');
            } else {
                cardGroup.classList.add('hidden');
                accountGroup.classList.add('hidden');
            }
        });
    });

    // Cadastro on-the-fly de novo cartão
    document.getElementById('btn-add-new-card').onclick = async () => {
        const name = prompt('Digite o nome do novo cartão (ex: Nubank, Visa):');
        if (name && name.trim()) {
            const cleanName = name.trim();
            await db.addCard({ id: 'c' + Date.now(), name: cleanName, brand: 'Outro', dueDay: 10 });
            await populateCardsAndAccountsOptions();
            document.getElementById('t-card-name').value = cleanName;
        }
    };

    // Cadastro on-the-fly de nova conta
    document.getElementById('btn-add-new-account').onclick = async () => {
        const name = prompt('Digite o nome da nova conta (ex: Bradesco, Itaú):');
        if (name && name.trim()) {
            const cleanName = name.trim();
            await db.addAccount(cleanName);
            await populateCardsAndAccountsOptions();
            document.getElementById('t-account-name').value = cleanName;
        }
    };

    // Mostrar/ocultar parcelamento
    instCheck.addEventListener('change', () => {
        if (instCheck.checked) {
            instGroup.classList.remove('hidden');
            updateInstallmentPreview();
        } else {
            instGroup.classList.add('hidden');
        }
    });

    const updateInstallmentPreview = () => {
        const totalAmount = parseFloat(amountInput.value);
        const count = parseInt(instCount.value);
        if (!isNaN(totalAmount) && totalAmount > 0 && !isNaN(count) && count >= 2) {
            const part = (totalAmount / count).toFixed(2);
            instPreview.textContent = `Serão lançadas ${count} parcelas de ${formatCurrency(part)}`;
        } else {
            instPreview.textContent = '';
        }
    };

    amountInput.addEventListener('input', updateInstallmentPreview);
    instCount.addEventListener('input', updateInstallmentPreview);

    form.onsubmit = async (e) => {
        e.preventDefault();
        const submitBtn = form.querySelector('.submit-btn');
        const originalHtml = submitBtn.innerHTML;
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<i data-lucide="loader" class="spin"></i> Salvando...';
        lucide.createIcons();

        try {
            const user = await db.getCurrentUser();
            const txType = form.elements.type.value;
            const baseDateVal = document.getElementById('t-date').value || hojeISO();
            const totalAmount = parseFloat(amountInput.value);
            let baseDescription = document.getElementById('t-desc').value || 'Transferência / PIX';
            // Meio-dia LOCAL: grava em ISO sem virar o dia (meio-dia no Brasil = 15h UTC)
            const baseDate = baseDateVal
                ? new Date(baseDateVal + 'T12:00:00')
                : (() => { const h = new Date(); return new Date(h.getFullYear(), h.getMonth(), h.getDate(), 12, 0, 0); })();

            // Trata tipo Especial: Transferência / PIX
            if (txType === 'transfer') {
                const sourceAcc = document.getElementById('transfer-source-account') ? document.getElementById('transfer-source-account').value : '';
                const destTypeRadio = form.querySelector('input[name="transfer_dest_type"]:checked');
                const isExternal = destTypeRadio && destTypeRadio.value === 'external';

                if (!sourceAcc) {
                    alert('Por favor, selecione a conta de origem.');
                    return;
                }

                if (isExternal) {
                    if (sourceAcc.startsWith('[Reserva:')) {
                        alert('Para fazer um PIX externo a partir da reserva, selecione uma conta bancária de origem (ou resgate primeiro para a conta).');
                        return;
                    }
                    const recipient = (document.getElementById('transfer-external-recipient')?.value || '').trim();
                    const cleanDesc = baseDescription.replace(/\[conta:[^\]]+\]/gi, '').trim();
                    const finalDesc = `${cleanDesc}${recipient ? ' para ' + recipient : ''} [conta: ${sourceAcc}]`;

                    await db.addTransaction({
                        user_id: user ? user.id : 'unknown',
                        type: 'expense',
                        amount: totalAmount,
                        description: finalDesc,
                        category: 'Outros',
                        date: baseDate.toISOString()
                    });
                } else {
                    const targetAcc = document.getElementById('transfer-target-account') ? document.getElementById('transfer-target-account').value : '';
                    if (!targetAcc) {
                        alert('Por favor, selecione a conta ou poupança de destino.');
                        return;
                    }
                    if (sourceAcc === targetAcc) {
                        alert('A conta de origem e de destino não podem ser as mesmas.');
                        return;
                    }

                    const cleanDesc = baseDescription.replace(/\[conta:[^\]]+\]|\[reserva:[^\]]+\]|\[poupan[çc]a:[^\]]+\]/gi, '').trim();
                    const sourceIsReserva = sourceAcc.startsWith('[Reserva:');
                    const targetIsReserva = targetAcc.startsWith('[Reserva:');
                    const targetIsPoupanca = targetAcc.startsWith('[Poupança:');

                    if (sourceIsReserva && (targetIsReserva || targetIsPoupanca)) {
                        alert('Selecione uma conta bancária de destino para resgatar da reserva.');
                        return;
                    }

                    if (!sourceIsReserva && (targetIsReserva || targetIsPoupanca)) {
                        // Depósito de conta corrente -> Reserva / Poupança (1 único lançamento de saída/reserva)
                        let extraTag = '';
                        if (targetIsReserva) {
                            const resBank = targetAcc.replace(/^\[Reserva:\s*/i, '').replace(/\]$/, '').trim();
                            extraTag = `[reserva: ${resBank}]`;
                        } else {
                            extraTag = targetAcc; // [Poupança: Nome]
                        }
                        await db.addTransaction({
                            user_id: user ? user.id : 'unknown',
                            type: 'expense',
                            amount: totalAmount,
                            description: `${cleanDesc} → ${targetAcc} [conta: ${sourceAcc}] ${extraTag}`.trim(),
                            category: 'Investimento/Poupança',
                            date: baseDate.toISOString()
                        });
                    } else if (sourceIsReserva && !targetIsReserva && !targetIsPoupanca) {
                        // Resgate de Reserva -> Conta Corrente (1 único lançamento de entrada/resgate)
                        const resBank = sourceAcc.replace(/^\[Reserva:\s*/i, '').replace(/\]$/, '').trim();
                        await db.addTransaction({
                            user_id: user ? user.id : 'unknown',
                            type: 'income',
                            amount: totalAmount,
                            description: `${cleanDesc} (Resgate de ${resBank}) [conta: ${targetAcc}] [reserva: ${resBank}]`.trim(),
                            category: 'Resgate de Investimento',
                            date: baseDate.toISOString()
                        });
                    } else {
                        // Transferência entre duas contas correntes
                        const outDesc = `${cleanDesc} para ${targetAcc} [conta: ${sourceAcc}]`;
                        const inDesc = `${cleanDesc} recebida de ${sourceAcc} [conta: ${targetAcc}]`;

                        await db.addTransactionBatch([
                            {
                                user_id: user ? user.id : 'unknown',
                                type: 'expense',
                                amount: totalAmount,
                                description: outDesc,
                                category: 'Outros',
                                date: baseDate.toISOString()
                            },
                            {
                                user_id: user ? user.id : 'unknown',
                                type: 'income',
                                amount: totalAmount,
                                description: inDesc,
                                category: 'Outros',
                                date: baseDate.toISOString()
                            }
                        ]);
                    }
                }

                form.reset();
                if (transferGroup) transferGroup.classList.add('hidden');
                if (paymentMethodSelector) paymentMethodSelector.classList.remove('hidden');
                if (catFormGroup) catFormGroup.classList.remove('hidden');
                if (targetInternalWrap) targetInternalWrap.classList.remove('hidden');
                if (targetExternalWrap) targetExternalWrap.classList.add('hidden');
                const internalRadio = form.querySelector('input[name="transfer_dest_type"][value="internal"]');
                if (internalRadio) internalRadio.checked = true;
                const expRadio = form.querySelector('input[name="type"][value="expense"]');
                if (expRadio) expRadio.checked = true;
                const contaRadio = form.querySelector('input[name="payment_method"][value="conta"]');
                if (contaRadio) contaRadio.checked = true;
                accountGroup.classList.remove('hidden');
                cardGroup.classList.add('hidden');
                document.getElementById('modal-transaction').classList.remove('active');
                await renderDashboard();
                return;
            }

            const paymentMethod = form.elements.payment_method.value;
            const category = document.getElementById('t-category').value;

            if (category === 'Pagamento de Fatura') {
                const today = new Date();
                today.setHours(0, 0, 0, 0);
                
                const selectedDate = new Date(baseDateVal + 'T12:00:00');
                selectedDate.setHours(0, 0, 0, 0);
                
                if (selectedDate < today) {
                    if (!confirm('⚠️ A data do pagamento é retroativa. Deseja continuar mesmo assim?')) {
                        submitBtn.disabled = false;
                        submitBtn.innerHTML = originalHtml;
                        lucide.createIcons();
                        return;
                    }
                }
            }

            let extraBadges = '';
            if (paymentMethod === 'vale' || category === 'Vale Alimentação') {
                if (!baseDescription.includes(' [VA]')) {
                    extraBadges += ' [VA]';
                }
            } else if (paymentMethod === 'cartao') {
                extraBadges += ' [cartão]';
                const cardName = document.getElementById('t-card-name').value;
                if (cardName) {
                    extraBadges += ` [conta: ${cardName}]`;
                }
            } else if (paymentMethod === 'conta') {
                const accountName = document.getElementById('t-account-name').value;
                if (accountName) {
                    extraBadges += ` [conta: ${accountName}]`;
                }
            }

            // Tag de caixinha de poupança
            if (category === 'Investimento/Poupança' || category === 'Resgate de Investimento') {
                const savingsGoalSel = document.getElementById('t-savings-goal');
                const goalName = savingsGoalSel ? savingsGoalSel.value : '';
                if (goalName && !baseDescription.includes('[Poupança:')) {
                    extraBadges += ` [Poupança: ${goalName}]`;
                }
            }

            const isParcelado = instCheck.checked;
            if (!isParcelado) {
                const finalDesc = baseDescription + extraBadges;
                await db.addTransaction({
                    user_id: user ? user.id : 'unknown',
                    type: form.elements.type.value,
                    amount: totalAmount,
                    description: finalDesc.trim(),
                    category: category,
                    date: baseDate.toISOString()
                });
            } else {
                const count = parseInt(instCount.value) || 2;
                const installmentAmount = parseFloat((totalAmount / count).toFixed(2));
                const txList = [];

                for (let i = 1; i <= count; i++) {
                    const futureDate = new Date(baseDate);
                    futureDate.setMonth(futureDate.getMonth() + (i - 1));

                    const installmentDesc = `${baseDescription} ${String(i).padStart(2,'0')}/${String(count).padStart(2,'0')}${extraBadges}`;

                    txList.push({
                        date: futureDate.toISOString(),
                        description: installmentDesc.trim(),
                        amount: installmentAmount,
                        type: form.elements.type.value,
                        category: category
                    });
                }

                await db.addTransactionBatch(txList);
            }

            form.reset();
            instCheck.checked = false;
            instGroup.classList.add('hidden');
            cardGroup.classList.add('hidden');
            accountGroup.classList.remove('hidden');
            if (savingsGoalGroup) savingsGoalGroup.classList.add('hidden');
            if (transferGroup) transferGroup.classList.add('hidden');
            if (paymentMethodSelector) paymentMethodSelector.classList.remove('hidden');
            if (catFormGroup) catFormGroup.classList.remove('hidden');
            // Garante seleção padrão em conta
            const contaRadio = form.querySelector('input[name="payment_method"][value="conta"]');
            if (contaRadio) contaRadio.checked = true;
            updateCategoryOptionsForm('t-category', 'expense');
            document.getElementById('modal-transaction').classList.remove('active');
            await renderDashboard();
            // Atualiza na hora a aba Cartão e o painel de faturas (limite, barra, ciclo)
            if (document.getElementById('view-cartao') && document.getElementById('view-cartao').classList.contains('active')) {
                await renderCardView();
            } else {
                await renderInvoicePanel().catch(() => {});
            }
        } catch (err) {
            console.error('Erro ao salvar transação manual:', err);
            alert('Erro ao salvar lançamento: ' + err.message);
        } finally {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalHtml;
            lucide.createIcons();
        }
    };
}

function setupGoalForm() {
    const form = document.getElementById('goal-form');
    if (!form) return;

    const limitFields = document.getElementById('goal-limit-fields');
    const dreamFields = document.getElementById('goal-dream-fields');

    form.elements.goal_type.forEach(radio => {
        radio.addEventListener('change', (e) => {
            if (e.target.value === 'limit') {
                limitFields.classList.remove('hidden');
                dreamFields.classList.add('hidden');
            } else {
                limitFields.classList.add('hidden');
                dreamFields.classList.remove('hidden');
            }
        });
    });

    form.onsubmit = async (e) => {
        e.preventDefault();
        const type = form.elements.goal_type.value;
        
        if (type === 'limit') {
            const cat = document.getElementById('g-category').value;
            const amt = document.getElementById('g-limit-amount').value;
            if(!cat || !amt) {
                alert('Preencha a categoria e o valor do limite.');
                return;
            }
            await db.addCategoryGoal(cat, amt);
        } else {
            const name = document.getElementById('g-dream-name').value;
            const tgt = document.getElementById('g-dream-target').value;
            const img = document.getElementById('g-dream-image').value || '';
            const bank = document.getElementById('g-dream-bank') ? document.getElementById('g-dream-bank').value : '';
            if(!name || !tgt) {
                alert('Preencha o nome do sonho e o valor necessário.');
                return;
            }
            await db.addSavingsGoal(name, tgt, img, bank);
        }

        form.reset();
        limitFields.classList.remove('hidden');
        dreamFields.classList.add('hidden');
        document.getElementById('modal-goal').classList.remove('active');
        await renderDashboard();
    };
}

function setupGuideModal() {
    document.getElementById('guide-btn').onclick = () =>
        document.getElementById('modal-guide').classList.add('active');
}

function setupSyncBtn() {
    const btn = document.getElementById('sync-btn');
    if (!btn) return;
    btn.onclick = async () => {
        btn.classList.add('syncing');
        try {
            await db.syncPendingActions();
        } catch (e) {
            console.error('Erro ao sincronizar lançamentos offline:', e);
        }
        await renderDashboard();
        if (document.getElementById('view-insights').classList.contains('active')) await renderInsights();
        setTimeout(() => btn.classList.remove('syncing'), 1000);
    };
}

function setupChangePasswordModal() {
    const btnOpen = document.getElementById('btn-open-change-password');
    const modal   = document.getElementById('modal-change-password');
    const btnConfirm = document.getElementById('btn-change-password-confirm');
    const errEl   = document.getElementById('cp-error');
    const sucEl   = document.getElementById('cp-success');

    if (!btnOpen || !modal || !btnConfirm) return;

    function openModal() {
        // Reset fields
        document.getElementById('cp-current').value  = '';
        document.getElementById('cp-new').value      = '';
        document.getElementById('cp-confirm').value  = '';
        if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
        if (sucEl)  sucEl.style.display = 'none';
        btnConfirm.disabled = false;
        btnConfirm.innerHTML = '<i data-lucide="shield-check"></i> Salvar Nova Senha';
        modal.classList.add('active');
        lucide.createIcons();
    }

    btnOpen.onclick = openModal;

    btnConfirm.onclick = async () => {
        const currentPwd = document.getElementById('cp-current').value;
        const newPwd     = document.getElementById('cp-new').value;
        const confirmPwd = document.getElementById('cp-confirm').value;

        if (errEl) { errEl.textContent = ''; errEl.classList.add('hidden'); }
        if (sucEl)  sucEl.style.display = 'none';

        if (!currentPwd || !newPwd || !confirmPwd) {
            if (errEl) { errEl.textContent = 'Preencha todos os campos.'; errEl.classList.remove('hidden'); }
            return;
        }
        if (newPwd !== confirmPwd) {
            if (errEl) { errEl.textContent = 'As senhas não coincidem.'; errEl.classList.remove('hidden'); }
            return;
        }
        if (newPwd.length < 6) {
            if (errEl) { errEl.textContent = 'A nova senha deve ter pelo menos 6 caracteres.'; errEl.classList.remove('hidden'); }
            return;
        }

        btnConfirm.disabled = true;
        btnConfirm.innerHTML = '<i data-lucide="loader" class="spin"></i> Salvando...';
        lucide.createIcons();

        const result = await db.changeOwnPassword(currentPwd, newPwd);

        if (result.ok) {
            if (sucEl) sucEl.style.display = 'block';
            document.getElementById('cp-current').value  = '';
            document.getElementById('cp-new').value      = '';
            document.getElementById('cp-confirm').value  = '';
            btnConfirm.innerHTML = '<i data-lucide="check-circle"></i> Senha Alterada!';
            setTimeout(() => {
                modal.classList.remove('active');
                btnConfirm.disabled = false;
                btnConfirm.innerHTML = '<i data-lucide="shield-check"></i> Salvar Nova Senha';
                lucide.createIcons();
            }, 2000);
        } else {
            if (errEl) { errEl.textContent = result.msg; errEl.classList.remove('hidden'); }
            btnConfirm.disabled = false;
            btnConfirm.innerHTML = '<i data-lucide="shield-check"></i> Salvar Nova Senha';
        }
        lucide.createIcons();
    };
}

async function renderUser() {
    const user = await db.getCurrentUser();
    if (!user) return;
    document.getElementById('current-user-avatar').textContent = user.avatar;
    document.getElementById('current-user-name').textContent   = user.name;
    const groupNameEl = document.getElementById('current-group-name');
    if (groupNameEl) {
        groupNameEl.textContent = user.familyName || 'Família';
    }
}

function getCategoryIcon(cat) {
    const icons = { 
        'Moradia':'home',
        'Alimentação':'shopping-cart',
        'Transporte':'car',
        'Saúde':'heart-pulse',
        'Lazer':'smile',
        'Outros':'package',
        'Água':'droplets',
        'Luz':'zap',
        'Telefone':'phone',
        'Cartão de Crédito':'credit-card',
        'Investimento/Poupança':'piggy-bank',
        'Resgate de Investimento':'landmark',
        'Salário':'banknote',
        'Vale Alimentação':'utensils'
    };
    return `<i data-lucide="${icons[cat]||'package'}"></i>`;
}

function formatCurrency(val) {
    return new Intl.NumberFormat('pt-BR', { style:'currency', currency:'BRL' }).format(val||0);
}

// Odometer-style smooth number counter animation
function animateValue(element, targetVal, duration = 800) {
    if (!element) return;
    
    // Cancel any active animation frame on this element to prevent overlap flickering
    if (element._animId) {
        cancelAnimationFrame(element._animId);
        element._animId = null;
    }
    
    // Set color class immediately
    if (targetVal < 0) {
        element.classList.add('negative');
    } else {
        element.classList.remove('negative');
    }

    let start = 0;
    const text = element.textContent || '';
    if (text) {
        // Strip everything except digits, minus sign, and comma (then replace comma with dot)
        const cleanText = text.replace(/[^0-9,-]/g, '').replace(',', '.');
        const parsed = parseFloat(cleanText);
        if (!isNaN(parsed)) {
            start = parsed;
        }
    }

    if (Math.abs(start - targetVal) < 0.01) {
        element.textContent = formatCurrency(targetVal);
        return;
    }

    const startTime = performance.now();
    function update(currentTime) {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        // Easing: easeOutQuad
        const ease = progress * (2 - progress);
        const current = start + (targetVal - start) * ease;
        element.textContent = formatCurrency(current);
        if (progress < 1) {
            element._animId = requestAnimationFrame(update);
        } else {
            element.textContent = formatCurrency(targetVal);
            element._animId = null;
        }
    }
    element._animId = requestAnimationFrame(update);
}


// ============ SMART INSIGHTS ENGINE ============
function generateSmartInsights(currentTxs, prevTxs, goal) {
    const insights = [];
    const currentExpenses = currentTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura');
    const prevExpenses = prevTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura');
    
    const currTotal = currentExpenses.reduce((sum, t) => sum + t.amount, 0);
    const prevTotal = prevExpenses.reduce((sum, t) => sum + t.amount, 0);

    // 1. Meta Insight
    if (goal > 0) {
        const pct = (currTotal / goal) * 100;
        if (pct > 100) {
            insights.push({ type: 'danger', icon: 'alert-triangle', text: `Atenção: Você ultrapassou sua meta mensal em ${formatCurrency(currTotal - goal)}!` });
        } else if (pct >= 85) {
            insights.push({ type: 'warning', icon: 'alert-circle', text: `Cuidado: Você já atingiu ${Math.round(pct)}% da sua meta. Segure os gastos!` });
        } else if (pct > 0 && pct < 50 && new Date().getDate() > 15) {
            insights.push({ type: 'success', icon: 'check-circle', text: `Ótimo ritmo! Você gastou menos da metade da meta e já passou do dia 15.` });
        }
    }

    // 2. Resumo do Mês
    if (currTotal > 0 && prevTotal > 0) {
        const diff = currTotal - prevTotal;
        const diffPct = Math.round((Math.abs(diff) / prevTotal) * 100);
        
        if (diff > 0) {
            insights.push({ type: 'warning', icon: 'trending-up', text: `Você gastou ${diffPct}% a mais neste mês comparado ao mês passado.` });
        } else {
            insights.push({ type: 'success', icon: 'trending-down', text: `Excelente! Você economizou ${formatCurrency(Math.abs(diff))} em relação ao último mês.` });
        }
    }

    // 3. Maior Vilão (Onde estou gastando mais)
    if (currTotal > 0) {
        const catMap = {};
        currentExpenses.forEach(t => catMap[t.category] = (catMap[t.category] || 0) + t.amount);
        const topCat = Object.entries(catMap).sort((a,b) => b[1] - a[1])[0];
        
        const catPct = Math.round((topCat[1] / currTotal) * 100);
        insights.push({ type: 'info', icon: 'pie-chart', text: `A maior parte do seu dinheiro (${catPct}%) está indo para <strong>${topCat[0]}</strong>.` });
        
        // 4. Aumento específico por categoria
        if (prevTotal > 0) {
            const prevCatMap = {};
            prevExpenses.forEach(t => prevCatMap[t.category] = (prevCatMap[t.category] || 0) + t.amount);
            
            const prevCatTotal = prevCatMap[topCat[0]] || 0;
            if (prevCatTotal > 0 && topCat[1] > prevCatTotal * 1.2) { // Aumento > 20%
                const catDiffPct = Math.round(((topCat[1] - prevCatTotal) / prevCatTotal) * 100);
                insights.push({ type: 'danger', icon: 'arrow-up-circle', text: `Seus gastos com <strong>${topCat[0]}</strong> aumentaram ${catDiffPct}% em relação ao mês passado!` });
            }
        }
    }
    
    if (insights.length === 0 && currTotal === 0) {
        insights.push({ type: 'info', icon: 'smile', text: `Nenhum gasto registrado ainda. Um mês limpo pela frente!` });
    }

    return insights;
}

function renderMultipleGoals(txsMonth, totalSavings, masterConfig, allTxs = []) {
    const container = document.getElementById('goals-list');
    if (!container) return;
    const catGoals = masterConfig.categoryGoals || {};
    const savingsGoals = masterConfig.savingsGoals || [];
    
    let limitsHtml = '';
    let dreamsHtml = '';
    let goalIndex = 0;
    
    // ── Limites de Categoria ──────────────────────────────────────────────
    for (const [cat, limit] of Object.entries(catGoals)) {
        const spent = txsMonth
            .filter(t => t.type === 'expense' && t.category === cat)
            .reduce((s, t) => s + t.amount, 0);
        const pct    = limit > 0 ? (spent / limit) * 100 : 0;
        const safePct = Math.min(pct, 100);
        const remaining = Math.max(limit - spent, 0);

        let colorClass = 'limit-safe';
        let statusIcon = '✅';
        if (pct >= 100) { colorClass = 'limit-danger';  statusIcon = '🚨'; }
        else if (pct >= 90) { colorClass = 'limit-danger';  statusIcon = '🔴'; }
        else if (pct >= 75) { colorClass = 'limit-warning'; statusIcon = '🟡'; }

        const delayMs = goalIndex * 80;
        goalIndex++;

        limitsHtml += `
        <div class="goal-item" style="animation-delay:${delayMs}ms">
            <div class="goal-item-header">
                <div class="goal-item-title"><i data-lucide="target"></i> ${cat}</div>
                <div class="goal-item-status">
                    <span class="goal-stat">${statusIcon} <strong>${formatCurrency(spent)}</strong> gastos</span>
                </div>
            </div>
            <div class="goal-progress-bar">
                <div class="goal-progress-fill ${colorClass}" style="width:${safePct.toFixed(1)}%;transition:width 1s cubic-bezier(0.16,1,0.3,1)"></div>
            </div>
            <div class="goal-meta-row">
                <span class="goal-pct-badge ${colorClass}">${pct.toFixed(0)}% usado</span>
                <span class="goal-remaining">Faltam: <strong>${formatCurrency(remaining)}</strong> de ${formatCurrency(limit)}</span>
            </div>
            <div class="goal-item-actions">
                <button data-delete-catgoal="${cat}"><i data-lucide="trash-2"></i></button>
            </div>
        </div>`;
    }

    // ── Sonhos / Metas de Poupança ────────────────────────────────────────
    for (const dream of savingsGoals) {
        // Calcula quanto foi guardado especificamente para este sonho ou banco vinculado
        let deposited = 0;
        if (savingsGoals.length === 1) {
            deposited = Math.max(totalSavings, 0);
        } else {
            const dreamNameLower = (dream.name || '').toLowerCase().trim();
            const dreamBankLower = (dream.bank || '').toLowerCase().trim();
            
            const matchedTxs = (allTxs || []).filter(t => {
                if (t.category !== 'Investimento/Poupança' && t.category !== 'Resgate de Investimento') return false;
                const desc = (t.description || '').toLowerCase();
                // 1ª prioridade: tag explícita [Poupança: NomeCaixinha]
                const tagMatch = desc.match(/\[poupança:\s*([^\]]+)\]/i);
                if (tagMatch && tagMatch[1].trim().toLowerCase() === dreamNameLower) return true;
                // 2ª prioridade: nome da caixinha no texto
                if (desc.includes(dreamNameLower)) return true;
                // 3ª prioridade: banco vinculado
                if (dreamBankLower && desc.includes(dreamBankLower)) return true;
                return false;
            });

            if (matchedTxs.length > 0) {
                // Conta apenas expense de Investimento/Poupança (evita duplicar com o income do par de transferência)
                const dep = matchedTxs.filter(t => t.category === 'Investimento/Poupança' && t.type === 'expense').reduce((s,t) => s + t.amount, 0);
                const red = matchedTxs.filter(t => t.category === 'Resgate de Investimento' && t.type === 'income').reduce((s,t) => s + t.amount, 0);
                deposited = Math.max(dep - red, 0);
            } else {
                // Rateio proporcional ou base geral
                deposited = Math.max(totalSavings / savingsGoals.length, 0);
            }
        }

        const target     = dream.target || 1;
        const remaining  = Math.max(target - deposited, 0);
        const pct        = (deposited / target) * 100;
        const safePct    = Math.min(pct, 100);
        const isComplete = deposited >= target;

        const delayMs = goalIndex * 80;
        goalIndex++;

        let etaText = '';
        if (!isComplete && deposited > 0) {
            etaText = `Faltam <strong>${formatCurrency(remaining)}</strong>`;
        } else if (isComplete) {
            etaText = '🎉 Concluído!';
        } else {
            etaText = `Faltam <strong>${formatCurrency(remaining)}</strong>`;
        }

        // Determina imagem do sonho baseada na URL cadastrada ou palavras-chave
        let dreamImage = dream.image || '';
        if (!dreamImage) {
            const nameLower = (dream.name || '').toLowerCase();
            if (nameLower.includes('carro') || nameLower.includes('veiculo') || nameLower.includes('auto')) {
                dreamImage = 'https://images.unsplash.com/photo-1503376780353-7e6692767b70?w=600&auto=format&fit=crop&q=80';
            } else if (nameLower.includes('moto')) {
                dreamImage = 'https://images.unsplash.com/photo-1558981806-ec527fa84c39?w=600&auto=format&fit=crop&q=80';
            } else if (nameLower.includes('viagem') || nameLower.includes('ferias') || nameLower.includes('férias') || nameLower.includes('praia') || nameLower.includes('viajar') || nameLower.includes('europa') || nameLower.includes('voo') || nameLower.includes('hotel')) {
                dreamImage = 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=600&auto=format&fit=crop&q=80';
            } else if (nameLower.includes('casa') || nameLower.includes('apartamento') || nameLower.includes('apto') || nameLower.includes('lar') || nameLower.includes('reforma') || nameLower.includes('construir') || nameLower.includes('móvel')) {
                dreamImage = 'https://images.unsplash.com/photo-1570129477492-45c003edd2be?w=600&auto=format&fit=crop&q=80';
            } else if (nameLower.includes('casamento') || nameLower.includes('festa') || nameLower.includes('noivado')) {
                dreamImage = 'https://images.unsplash.com/photo-1519741497674-611481863552?w=600&auto=format&fit=crop&q=80';
            } else if (nameLower.includes('computador') || nameLower.includes('notebook') || nameLower.includes('macbook') || nameLower.includes('pc') || nameLower.includes('celular') || nameLower.includes('iphone') || nameLower.includes('ipad') || nameLower.includes('tablet')) {
                dreamImage = 'https://images.unsplash.com/photo-1496181130204-755241544e35?w=600&auto=format&fit=crop&q=80';
            } else {
                dreamImage = 'https://images.unsplash.com/photo-1579621970563-ebec7560ff3e?w=600&auto=format&fit=crop&q=80'; // Default coins/finance theme
            }
        }

        const bankBadge = dream.bank ? `<span class="label" style="font-size:0.65rem; background: rgba(59,130,246,0.3); border: 1px solid rgba(59,130,246,0.5); color: #93c5fd; padding: 2px 6px; border-radius: 4px; margin-left: 6px;"><i data-lucide="landmark" style="width:10px;height:10px;display:inline-block;vertical-align:middle;margin-right:2px;"></i>${dream.bank}</span>` : '';

        dreamsHtml += `
        <div class="dream-card" style="animation-delay:${delayMs}ms; background-image: linear-gradient(180deg, rgba(0,0,0,0.2) 0%, rgba(0,0,0,0.85) 100%), url('${dreamImage}');">
            <div class="dream-card-header">
                <div class="dream-card-title"><i data-lucide="star" style="width:16px;height:16px;color:#a855f7;display:inline-block;margin-right:4px;"></i> ${dream.name} ${bankBadge}</div>
                <div style="display: flex; align-items: center; gap: 4px;">
                    <button class="dream-edit-btn" data-edit-dream="${dream.id}" data-dream-name="${dream.name}" data-dream-target="${target}" data-dream-bank="${dream.bank || ''}" title="Editar Conta/Banco ou Valor" style="background: rgba(255,255,255,0.15); border: none; border-radius: 6px; color: #fff; cursor: pointer; padding: 4px 6px; display: flex; align-items: center;"><i data-lucide="edit-3" style="width:13px;height:13px;"></i></button>
                    <button class="dream-delete-btn" data-delete-dream="${dream.id}" title="Excluir Sonho"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                </div>
            </div>
            <div class="dream-card-body">
                <div class="dream-card-progress-text">
                    <span class="dream-card-saved">💰 <strong>${formatCurrency(deposited)}</strong> guardados</span>
                    <span class="dream-card-pct">${safePct.toFixed(0)}%</span>
                </div>
                <div class="dream-progress-bar">
                    <div class="dream-progress-fill" style="width:${safePct.toFixed(1)}%; transition: width 1.2s cubic-bezier(0.16,1,0.3,1)"></div>
                </div>
                <div class="dream-card-footer">
                    <span>${etaText} de <strong>${formatCurrency(target)}</strong></span>
                </div>
            </div>
        </div>`;
    }

    let finalHtml = '';
    if (limitsHtml) {
        finalHtml += `
        <div style="margin-bottom: 0.5rem; font-weight: 700; font-size: 0.95rem; color: var(--text-secondary); display:flex; align-items:center; gap:0.4rem;"><i data-lucide="target" style="width:16px;height:16px;"></i> Limites de Categoria</div>
        <div class="goals-container" style="margin-bottom: 1.5rem;">${limitsHtml}</div>`;
    }
    if (dreamsHtml) {
        finalHtml += `
        <div style="margin-top: 1rem; margin-bottom: 0.5rem; font-weight: 700; font-size: 0.95rem; color: var(--text-secondary); display:flex; align-items:center; gap:0.4rem;"><i data-lucide="sparkles" style="width:16px;height:16px;color:#a855f7;"></i> Nossos Sonhos</div>
        <div class="dreams-grid" style="margin-bottom: 1.5rem;">${dreamsHtml}</div>`;
    }

    if (!finalHtml) {
        container.innerHTML = '<p class="label" style="text-align:center;padding:1rem;">Nenhum objetivo definido.</p>';
    } else {
        container.innerHTML = finalHtml;
        // Animar barras de progresso após render
        requestAnimationFrame(() => {
            container.querySelectorAll('.goal-progress-fill, .dream-progress-fill').forEach(bar => {
                const w = bar.style.width;
                bar.style.width = '0%';
                requestAnimationFrame(() => { bar.style.width = w; });
            });
        });
    }
    lucide.createIcons();
}

function updateWeeklySavingsAchievement(allTxs, masterConfig) {
    const card = document.getElementById('weekly-achievement-card');
    if (!card) return;

    const weeklyGoal = masterConfig.weeklySavingsGoal || 0;
    if (weeklyGoal <= 0) {
        card.classList.add('hidden');
        return;
    }

    card.classList.remove('hidden');

    // Calcula início da semana atual (segunda-feira às 00:00:00 local)
    const today = new Date();
    const day = today.getDay();
    const diffToMonday = today.getDate() - day + (day === 0 ? -6 : 1);
    const startOfWeek = new Date(today.setDate(diffToMonday));
    startOfWeek.setHours(0, 0, 0, 0);

    const now = new Date();
    const currentWeekTxs = allTxs.filter(t => {
        const tDate = new Date(t.date);
        return tDate >= startOfWeek && tDate <= now;
    });

    // Filtros de transação
    const isVale = (t) => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));
    const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name.toLowerCase().trim());
    const isCard = (t) => isCardTransaction(t, cardNames);


    const weeklyIncome = currentWeekTxs
        .filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura')
        .reduce((sum, t) => sum + t.amount, 0);

    const weeklyExpense = currentWeekTxs
        .filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura')
        .reduce((sum, t) => sum + t.amount, 0);

    const weeklySaved = weeklyIncome - weeklyExpense;
    const currentSaved = Math.max(weeklySaved, 0);
    const pct = weeklyGoal > 0 ? (currentSaved / weeklyGoal) * 100 : 0;
    const safePct = Math.min(pct, 100);

    const bar = document.getElementById('weekly-achievement-bar');
    const progressEl = document.getElementById('weekly-achievement-progress');
    const savedAmountEl = document.getElementById('weekly-saved-amount');
    const textEl = document.getElementById('weekly-achievement-text');
    const badgeEl = document.getElementById('weekly-achievement-badge');

    savedAmountEl.textContent = formatCurrency(currentSaved);
    progressEl.textContent = `${safePct.toFixed(0)}%`;
    bar.style.width = `${safePct}%`;

    // Chave da semana para persistir notificação única
    const weekYearKey = `${startOfWeek.getFullYear()}-W${getWeekNumber(startOfWeek)}`;

    if (pct >= 100) {
        card.style.background = 'linear-gradient(135deg, rgba(234, 179, 8, 0.2), rgba(245, 158, 11, 0.12))';
        card.style.borderColor = 'rgba(234, 179, 8, 0.5)';
        badgeEl.textContent = 'Meta Batida! 🏆';
        badgeEl.style.background = 'rgba(234, 179, 8, 0.25)';
        badgeEl.style.color = '#fef08a';
        textEl.innerHTML = `<strong>Incrível!</strong> Vocês economizaram <strong>${formatCurrency(currentSaved)}</strong> esta semana e bateram a meta de <strong>${formatCurrency(weeklyGoal)}</strong>! 💖`;
        
        const notificationKey = 'notified_weekly_savings_' + weekYearKey;
        if (!localStorage.getItem(notificationKey)) {
            localStorage.setItem(notificationKey, 'true');
            showCelebrationToast(currentSaved, weeklyGoal);
        }
    } else {
        card.style.background = 'linear-gradient(135deg, rgba(99,102,241,0.08), rgba(129,140,248,0.04))';
        card.style.borderColor = 'var(--border-glass)';
        badgeEl.textContent = 'Falta pouco! 🌱';
        badgeEl.style.background = 'rgba(99, 102, 241, 0.15)';
        badgeEl.style.color = '#c7d2fe';
        const remaining = weeklyGoal - currentSaved;
        textEl.innerHTML = `Meta semanal de <strong>${formatCurrency(weeklyGoal)}</strong>. Faltam <strong>${formatCurrency(remaining)}</strong> para bater a meta!`;
    }
}

function getWeekNumber(d) {
    d = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    var yearStart = new Date(Date.UTC(d.getUTCFullYear(),0,1));
    var weekNo = Math.ceil(( ( (d - yearStart) / 86400000) + 1)/7);
    return weekNo;
}

function showCelebrationToast(saved, goal) {
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay active';
    overlay.style.zIndex = '9999';
    overlay.style.display = 'flex';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.padding = '1.5rem';
    overlay.style.background = 'rgba(2, 6, 23, 0.85)';
    overlay.style.backdropFilter = 'blur(12px)';

    overlay.innerHTML = `
        <div class="glass-modal" style="max-width: 420px; width: 100%; border-radius: 28px; border: 1px solid rgba(234, 179, 8, 0.4); background: linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(2, 6, 23, 0.98)); padding: 2rem; text-align: center; box-shadow: 0 25px 50px -12px rgba(234, 179, 8, 0.25); transform: translateY(20px); transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);">
            <div style="font-size: 4rem; margin-bottom: 1rem; display: inline-block;">🏆</div>
            <h3 style="font-size: 1.5rem; font-weight: 800; margin-bottom: 0.5rem; background: linear-gradient(to right, #fef08a, #f59e0b); -webkit-background-clip: text; -webkit-text-fill-color: transparent;">Meta Batida!</h3>
            <h4 style="font-size: 1.1rem; color: #fff; margin-bottom: 1rem; font-weight: 600;">Parabéns ao Casal! 💖</h4>
            <p style="font-size: 0.95rem; color: var(--text-secondary); line-height: 1.5; margin-bottom: 1.5rem;">
                Vocês economizaram <strong style="color: #fff; font-size: 1.1rem;">${formatCurrency(saved)}</strong> esta semana, superando a meta de <strong style="color: var(--accent-orange);">${formatCurrency(goal)}</strong>! Cada conquista aproxima vocês dos seus sonhos.
            </p>
            <button id="btn-celebrate-close" class="submit-btn" style="background: linear-gradient(135deg, #f59e0b, #eab308); border: none; box-shadow: 0 8px 25px rgba(245, 158, 11, 0.3);">Sensacional! 🚀</button>
        </div>
    `;

    document.body.appendChild(overlay);
    
    setTimeout(() => {
        const modal = overlay.querySelector('.glass-modal');
        if (modal) modal.style.transform = 'translateY(0)';
    }, 10);

    const closeBtn = overlay.querySelector('#btn-celebrate-close');
    closeBtn.onclick = () => {
        overlay.remove();
    };
}

function updateDailyChart(txs, month, year) {
    const ctx = document.getElementById('dailyChart');
    if(!ctx) return;
    
    // Dias do mês
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const labels = Array.from({length: daysInMonth}, (_, i) => i + 1);
    
    const dailyData = new Array(daysInMonth).fill(0);
    
    txs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura').forEach(t => {
        const d = new Date(t.date).getDate();
        if (d >= 1 && d <= daysInMonth) {
            dailyData[d-1] += t.amount;
        }
    });

    if (dailyChart) dailyChart.destroy();
    
    dailyChart = new Chart(ctx.getContext('2d'), {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Gastos Diários',
                data: dailyData,
                borderColor: '#38bdf8',
                backgroundColor: 'rgba(56, 189, 248, 0.08)',
                borderWidth: 2.5,
                tension: 0.35,
                fill: true,
                pointRadius: 2.5,
                pointBackgroundColor: '#38bdf8',
                pointBorderColor: '#0f172a',
                pointBorderWidth: 1.5,
                pointHoverRadius: 5.5,
                pointHoverBackgroundColor: '#38bdf8',
                pointHoverBorderColor: '#fff',
                pointHoverBorderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { 
                legend: { display: false },
                tooltip: {
                    backgroundColor: 'rgba(15, 23, 42, 0.95)',
                    titleColor: '#fff',
                    bodyColor: '#38bdf8',
                    borderColor: 'rgba(255, 255, 255, 0.1)',
                    borderWidth: 1,
                    padding: 10,
                    cornerRadius: 8,
                    titleFont: { family: 'Outfit', size: 12, weight: 'bold' },
                    bodyFont: { family: 'Inter', size: 12 },
                    callbacks: {
                        title: (tooltipItems) => `Dia ${tooltipItems[0].label}`,
                        label: (ctx) => ` Gasto: ${Number(ctx.raw).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
                    }
                }
            },
            scales: {
                x: {
                    grid: { display: false },
                    ticks: {
                        color: '#64748b',
                        font: { family: 'Inter', size: 10 },
                        maxTicksLimit: 15
                    }
                },
                y: {
                    grid: { color: 'rgba(255,255,255,0.04)' },
                    ticks: {
                        color: '#64748b',
                        font: { family: 'Inter', size: 10 },
                        callback: v => 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })
                    },
                    beginAtZero: true
                }
            }
        }
    });
}

// ============ DASHBOARD CATEGORY DONUT CHART ============
function updateDashboardCategoryChart(txs) {
    const ctx = document.getElementById('dashCategoryChart');
    if (!ctx) return;

    const catMap = {};
    const isPoupanca = t => t.category === 'Investimento/Poupança' || t.category === 'Resgate de Investimento';
    txs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura' && t.category !== 'Cartão de Crédito' && !isPoupanca(t)).forEach(t => {
        const cat = t.category || 'Outros';
        catMap[cat] = (catMap[cat] || 0) + t.amount;
    });

    const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (sorted.length === 0) {
        ctx.parentElement.style.display = 'none';
        return;
    }
    ctx.parentElement.style.display = '';

    const colors = ['#6366f1','#f59e0b','#22c55e','#f43f5e','#38bdf8','#a855f7'];

    if (dashCategoryChart) dashCategoryChart.destroy();
    dashCategoryChart = new Chart(ctx.getContext('2d'), {
        type: 'doughnut',
        data: {
            labels: sorted.map(([c]) => c),
            datasets: [{ data: sorted.map(([,v]) => v), backgroundColor: colors, borderWidth: 2, borderColor: '#0f172a' }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '65%',
            plugins: {
                legend: {
                    position: 'right',
                    labels: { color: '#94a3b8', font: { size: 11 }, boxWidth: 10, padding: 8 }
                },
                tooltip: {
                    callbacks: {
                        label: ctx => ` ${ctx.label}: ${Number(ctx.raw).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}`
                    }
                }
            }
        }
    });
}

// ============ DASHBOARD 6-MONTH TREND CHART ============
function updateDashboardTrendChart(allTxs) {
    const ctx = document.getElementById('dashTrendChart');
    if (!ctx) return;

    const now = new Date();
    const months = [];
    const labels = [];
    const monthNames = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

    for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        months.push({ m: d.getMonth(), y: d.getFullYear() });
        labels.push(monthNames[d.getMonth()] + '/' + String(d.getFullYear()).slice(2));
    }

    const incData = [], expData = [];
    months.forEach(({ m, y }) => {
        const mTxs = allTxs.filter(t => {
            const d = new Date(t.date);
            return d.getMonth() === m && d.getFullYear() === y;
        });
        incData.push(mTxs.filter(t => t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0));
        expData.push(mTxs.filter(t => t.type === 'expense' && t.category !== 'Pagamento de Fatura').reduce((s,t) => s + t.amount, 0));
    });

    if (dashTrendChart) dashTrendChart.destroy();
    dashTrendChart = new Chart(ctx.getContext('2d'), {
        type: 'bar',
        data: {
            labels,
            datasets: [
                { label: 'Receitas', data: incData, backgroundColor: 'rgba(34,197,94,0.75)', borderRadius: 6 },
                { label: 'Despesas', data: expData, backgroundColor: 'rgba(244,63,94,0.75)', borderRadius: 6 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: '#94a3b8', font: { size: 11 }, boxWidth: 10 } },
                tooltip: {
                    callbacks: {
                        label: ctx => ` ${ctx.dataset.label}: ${Number(ctx.raw).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}`
                    }
                }
            },
            scales: {
                x: { ticks: { color: '#64748b', font: { size: 10 } }, grid: { display: false } },
                y: { ticks: { color: '#64748b', font: { size: 10 }, callback: v => 'R$' + (v/1000).toFixed(0) + 'k' }, grid: { color: 'rgba(255,255,255,0.04)' }, beginAtZero: true }
            }
        }
    });
}

// ============================================================
// IMPORTAÇÃO DE FATURA CSV / OFX / OFC
// ============================================================

// Categorias disponíveis para o select da tabela de revisão
const IMPORT_CATEGORIES = [
    'Cartão de Crédito', 'Pagamento de Fatura', 'Alimentação', 'Transporte', 'Saúde',
    'Lazer', 'Moradia', 'Água', 'Luz', 'Telefone',
    'Investimento/Poupança', 'Outros'
];

// Guardamos o texto do último arquivo lido para re-parsear CSV
let _lastFileText = '';
let _lastFileType = '';
let _parsedImportItems = [];
let _lastFutureCount = 0;

// Heurística de categoria baseada em palavras-chave da descrição
function guessCategory(desc) {
    const d = (desc || '').toLowerCase();
    if (/pagamento\s*fatura|pagto\s*fatura|fatura\s*cart[aã]o|pagamento\s*cart[aã]o/i.test(d)) return 'Pagamento de Fatura';
    if (/uber|99|taxi|combustivel|gasolina|pedágio|posto|estacion/.test(d)) return 'Transporte';
    if (/ifood|rappi|restaurante|lanche|padaria|supermercado|mercado|hortifruti|açougue|pão|pizza|hamburger/.test(d)) return 'Alimentação';
    if (/netflix|spotify|amazon prime|hbo|disney|cinema|clube|academia|lazer|jogo|game/.test(d)) return 'Lazer';
    if (/farmácia|hospital|médico|dentist|plano de saúde|drogaria|remédio/.test(d)) return 'Saúde';
    if (/água|saneamento|sabesp|copasa/.test(d)) return 'Água';
    if (/luz|energia|celesc|cemig|enel|light/.test(d)) return 'Luz';
    if (/telefone|claro|vivo|tim|oi|net|internet|fibra/.test(d)) return 'Telefone';
    if (/aluguel|condomínio|iptu|moradia|casa/.test(d)) return 'Moradia';
    return 'Cartão de Crédito';
}

function isCardPayment(desc) {
    if (!desc) return false;
    const d = desc.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/juros|iof|multa|compra/i.test(d)) return false;
    if (/salario|provento|folha|honorarios|fornecedor|resgate|aplicacao|investimento/i.test(d)) return false;
    
    // Deve conter fatura ou cartao ou ser explicitamente um pagamento de cartao conhecido
    const hasCardWord = /fatura|cartao|credit|c\.cred|nubank|itaucard|bradescard|visa|mastercard|elo|hipercard/i.test(d);
    
    if (hasCardWord) {
        if (/pagamento|pagto|pgto|pag\b|liquidacao|recebido|efetuado|debito|credito|deb\.?aut/i.test(d)) {
            return true;
        }
        if (/^(pagamento|pagto|pgto|pgto\.|pagto\.)\b/i.test(d.trim())) return true;
    }
    
    return /pagamento\s*(recebido|efetuado|de\s*fatura|da\s*fatura|fatura|cartao|do\s*cartao)|pagto\s*(fatura|cartao)|pgto\s*(fatura|cartao)/i.test(d) ||
           /pgto\.?\s*fatura|pagto\.?\s*fatura|pgto\.?\s*cartao|pagto\.?\s*cartao/i.test(d) ||
           /credito\s*pagamento|pagamento\s*credito/i.test(d);
}

function isCardTransaction(t, cardNames = []) {
    if (!t) return false;
    const desc = t.description || '';
    // Normaliza removendo acentos para comparação
    const lowerDesc = desc.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    
    // Normalizar categoria
    const categoryLower = (t.category || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const isCardCat = categoryLower.includes('cartao de credito');
    
    // Detecta tag [cartão] ou [cartao] (com ou sem acento, maiúscula ou minúscula)
    const hasCartaoTag = /\[cart[aã]o\]/i.test(desc);

    if (isCardCat || isCardPayment(desc) || hasCartaoTag || !!t.cardId || !!t.invoiceId) {
        return true;
    }
    
    // Verifica se [conta: X] aponta para um cartão cadastrado
    const match = lowerDesc.match(/\[conta:\s*([^\]]+)\]/);
    if (match) {
        const accName = match[1].trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        // Comparar com cartões registrados (normalizados)
        const normalizedCardNames = cardNames.map(name =>
            name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
        );
        if (normalizedCardNames.includes(accName)) {
            return true;
        }
        
        // Palavras-chave de cartão no nome da conta
        if (accName.includes('cartao') || accName.includes('credit') ||
            accName.includes('nubank') || accName.includes('nuback') ||
            accName.includes('digio') || accName.includes('neon')) {
            return true;
        }
    }
    return false;
}

/**
 * Identifica lançamentos-espelho legados (income com categoria Investimento/Poupança)
 * que nunca devem entrar no saldo em conta nem duplicar a reserva.
 */
function isInternalSavingsMirrorTx(t) {
    return !!t && t.category === 'Investimento/Poupança' && t.type === 'income';
}

/**
 * Determina a qual conta bancária pertence um lançamento de poupança/reserva.
 */
function getSavingsBankForTx(t, dreams = [], sortedAccountsList = []) {
    const desc = t && t.description ? t.description : '';
    const findAccount = (name) => {
        if (!name) return null;
        const clean = name.trim().toLowerCase();
        return sortedAccountsList.find(a => a.toLowerCase() === clean) || null;
    };

    // 1. Tag explícita [reserva: Banco]
    const mRes = desc.match(/\[reserva:\s*([^\]]+)\]/i);
    if (mRes) {
        const acc = findAccount(mRes[1]);
        if (acc) return acc;
    }

    // 2. Tag explícita [Poupança: Caixinha] -> banco vinculado na caixinha
    const mPoup = desc.match(/\[poupan[çc]a:\s*([^\]]+)\]/i);
    if (mPoup) {
        const dreamNameLower = mPoup[1].trim().toLowerCase();
        const dream = (dreams || []).find(d => (d.name || '').trim().toLowerCase() === dreamNameLower);
        if (dream && dream.bank) {
            const acc = findAccount(dream.bank);
            if (acc) return acc;
        }
    }

    // 3. Tag explícita [conta: Banco]
    const mAcc = desc.match(/\[conta:\s*([^\]]+)\]/i);
    if (mAcc) {
        const acc = findAccount(mAcc[1]);
        if (acc) return acc;
    }

    // 4. Lançamento antigo sem tag -> cai na conta padrão histórica (primeira conta)
    return sortedAccountsList[0] || 'Conta Principal';
}

/**
 * Calcula o total da reserva e o saldo de reserva individual de cada banco.
 */
function computeSavingsByBank(allTxs = [], dreams = [], sortedAccountsList = []) {
    const bankSavings = {};
    sortedAccountsList.forEach(a => { bankSavings[a] = 0; });

    let totalInvested = 0;
    let totalRedeemed = 0;

    (allTxs || []).forEach(t => {
        const isDep = t.category === 'Investimento/Poupança' && t.type === 'expense';
        const isRed = t.category === 'Resgate de Investimento' && t.type === 'income';
        if (!isDep && !isRed) return;

        const bank = getSavingsBankForTx(t, dreams, sortedAccountsList);
        if (bankSavings[bank] === undefined) bankSavings[bank] = 0;

        if (isDep) {
            totalInvested += t.amount;
            bankSavings[bank] += t.amount;
        } else {
            totalRedeemed += t.amount;
            bankSavings[bank] -= t.amount;
        }
    });

    Object.keys(bankSavings).forEach(k => {
        bankSavings[k] = Math.max(bankSavings[k], 0);
    });

    return {
        totalSavings: Math.max(totalInvested - totalRedeemed, 0),
        bankSavings
    };
}


// Detecta padrão de parcelas: "01/12", "Parc 1/5", "1 de 12", "001/012"
function detectInstallmentPattern(desc) {
    const patterns = [
        /\b(\d{1,3})\s*\/\s*(\d{1,3})\b/,        // 01/12 ou 1/5
        /parc(?:ela)?\s*(\d{1,3})\s*(?:de|\/)\s*(\d{1,3})/i,  // Parcela 1 de 12
        /(\d{1,3})\s*de\s*(\d{1,3})\s*(?:x|parc)/i,           // 1 de 12x
    ];
    for (const re of patterns) {
        const m = desc.match(re);
        if (m) {
            const current = parseInt(m[1], 10);
            const total   = parseInt(m[2], 10);
            if (current >= 1 && total >= 2 && current <= total && total <= 72) {
                return { current, total };
            }
        }
    }
    return null;
}

// Converte string de data de vários formatos para objeto Date
function parseDate(str) {
    if (!str) return new Date();
    str = str.trim();
    
    // Remove qualquer informação de hora se houver (ex: "27/05/2026 10:30:00" -> "27/05/2026")
    const datePart = str.split(/\s+/)[0];
    
    let parsedDate = null;
    const currentYear = new Date().getFullYear();

    // 1. Formato OFX: YYYYMMDD
    if (/^\d{8}$/.test(datePart)) {
        const y = datePart.slice(0, 4);
        const mo = datePart.slice(4, 6);
        const d = datePart.slice(6, 8);
        parsedDate = new Date(`${y}-${mo}-${d}T12:00:00`);
    }

    // 2. Mapeamento de meses em português (abreviações e nomes completos)
    const ptMonths = {
        jan: '01', janeiro: '01',
        fev: '02', fevereiro: '02',
        mar: '03', marco: '03', março: '03',
        abr: '04', abril: '04',
        mai: '05', maio: '05',
        jun: '06', junho: '06',
        jul: '07', julho: '07',
        ago: '08', agosto: '08',
        set: '09', setembro: '09',
        out: '10', outubro: '10',
        nov: '11', novembro: '11',
        dez: '12', dezembro: '12'
    };

    if (!parsedDate || isNaN(parsedDate.getTime())) {
        // Tenta encontrar padrões com texto de mês em português (ex: "27-Mai-26", "27/Mai/2026", "27 Mai", "27 Março")
        const textMonthMatch = datePart.match(/^(\d{1,2})[\/\-\.\s]([a-zA-ZçÇãÃõÕéÉ]+)(?:[\/\-\.\s](\d{2,4}))?$/i);
        if (textMonthMatch) {
            const d = textMonthMatch[1].padStart(2, '0');
            const monthText = textMonthMatch[2].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            const m = ptMonths[monthText.slice(0, 3)] || ptMonths[monthText];
            
            if (m) {
                let y = textMonthMatch[3];
                if (!y) {
                    y = String(currentYear);
                } else if (y.length === 2) {
                    y = '20' + y;
                }
                parsedDate = new Date(`${y}-${m}-${d}T12:00:00`);
            }
        }
    }

    if (!parsedDate || isNaN(parsedDate.getTime())) {
        // dd/mm/yyyy ou dd/mm/yy ou dd-mm-yyyy etc.
        const dmyMatch = datePart.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
        if (dmyMatch) {
            const [, d, m, y] = dmyMatch;
            const year = y.length === 2 ? '20' + y : y;
            parsedDate = new Date(`${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T12:00:00`);
        }
    }

    if (!parsedDate || isNaN(parsedDate.getTime())) {
        // Sem o ano: dd/mm ou dd-mm
        const dmMatch = datePart.match(/^(\d{1,2})[\/\-\.](\d{1,2})$/);
        if (dmMatch) {
            const [, d, m] = dmMatch;
            parsedDate = new Date(`${currentYear}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T12:00:00`);
        }
    }

    if (!parsedDate || isNaN(parsedDate.getTime())) {
        // yyyy/mm/dd ou yyyy-mm-dd
        const ymdMatch = datePart.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
        if (ymdMatch) {
            const [, y, m, d] = ymdMatch;
            parsedDate = new Date(`${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T12:00:00`);
        }
    }

    if (!parsedDate || isNaN(parsedDate.getTime())) {
        parsedDate = new Date(datePart);
    }

    return (!parsedDate || isNaN(parsedDate.getTime())) ? new Date() : parsedDate;
}

// Converte string de valor em número (trata de forma inteligente formato PT-BR e US/EN)
function parseAmount(str) {
    if (typeof str === 'number') return Math.abs(str);
    if (!str) return 0;
    
    let clean = String(str).trim().replace(/\s/g, '');
    // Remove símbolo de moeda
    clean = clean.replace(/[R$€£¥]/g, '');
    
    const lastComma = clean.lastIndexOf(',');
    const lastDot = clean.lastIndexOf('.');
    
    if (lastComma > lastDot) {
        // PT-BR: vírgula é decimal (ex: 1.234,56 ou 1234,56)
        clean = clean.replace(/\./g, '').replace(',', '.');
    } else if (lastDot > lastComma) {
        // US/EN: ponto é decimal (ex: 1,234.56 ou 1234.56)
        clean = clean.replace(/,/g, '');
    } else {
        // Sem separadores múltiplos, substitui vírgula por ponto
        clean = clean.replace(',', '.');
    }
    
    const val = parseFloat(clean);
    return isNaN(val) ? 0 : Math.abs(val);
}

// ---- Parser OFX / OFC ----
function parseOFX(text) {
    const transactions = [];
    // Normaliza quebras de linha
    const content = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Extrai blocos <STMTTRN>
    const blockRe = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
    let blockMatch;
    while ((blockMatch = blockRe.exec(content)) !== null) {
        const block = blockMatch[1];
        const get = (tag) => {
            const m = block.match(new RegExp(`<${tag}>([^<\n\r]+)`, 'i'));
            return m ? m[1].trim() : '';
        };
        const dateStr = get('DTPOSTED') || get('DTUSER');
        const amtStr  = get('TRNAMT');
        const memo    = get('MEMO') || get('NAME') || '';
        const trnType = get('TRNTYPE'); // DEBIT / CREDIT / etc.

        const amount = parseFloat(amtStr);
        if (!memo && amount === 0) continue;

        const cardPmt = isCardPayment(memo);
        transactions.push({
            date:    parseDate(dateStr),
            description: memo,
            amount:  Math.abs(amount),
            rawAmount: amount,
            // Pagamento de fatura é sempre despesa (sai do dinheiro), nunca receita
            type: cardPmt ? 'expense' : ((amount < 0 || trnType === 'DEBIT') ? 'expense' : 'income'),
            category: cardPmt ? 'Pagamento de Fatura' : guessCategory(memo),
            _isCardPayment: cardPmt,
        });
    }

    // Fallback: tenta formato SGML sem </STMTTRN>
    if (transactions.length === 0) {
        const lines = content.split('\n');
        let current = {};
        for (const line of lines) {
            const tag = line.match(/^<([^/][^>]*)>(.*)$/);
            if (!tag) continue;
            const [, name, val] = tag;
            const uName = name.toUpperCase();
            if (uName === 'STMTTRN') { current = {}; continue; }
            if (uName === 'DTPOSTED') current.date = parseDate(val);
            if (uName === 'TRNAMT')   current.rawAmount = parseFloat(val);
            if (uName === 'MEMO')     current.description = val.trim();
            if (uName === 'NAME' && !current.description) current.description = val.trim();
            if (uName === 'TRNTYPE')  current.trnType = val.trim();

            // Quando temos os campos principais, salva
            if (current.date && current.rawAmount !== undefined && current.description) {
                const amt = current.rawAmount;
                const cardPmt2 = isCardPayment(current.description);
                transactions.push({
                    date:    current.date,
                    description: current.description,
                    amount:  Math.abs(amt),
                    rawAmount: amt,
                    // Pagamento de fatura é sempre despesa (sai do dinheiro), nunca receita
                    type: cardPmt2 ? 'expense' : ((amt < 0 || current.trnType === 'DEBIT') ? 'expense' : 'income'),
                    category: cardPmt2 ? 'Pagamento de Fatura' : guessCategory(current.description),
                    _isCardPayment: cardPmt2,
                });
                current = {};
            }
        }
    }
    return transactions;
}

// ---- Auto-detecta colunas e delimitador do CSV ----
function detectCSVColumns(text, sep) {
    const lines = text.split(/\r\n|\r|\n/).filter(l => l.trim() !== '');
    const maxHeaderLines = Math.min(lines.length, 15);

    const dateKeywords = ['data', 'date', 'dt', 'lançamento', 'lancamento', 'movimentação', 'movimentacao', 'dia'];
    const descKeywords = ['descrição', 'descricao', 'description', 'histórico', 'historico', 'estabelecimento', 'título', 'titulo', 'detalhe', 'transação', 'transacao', 'nome', 'title', 'memo'];
    const amountKeywords = ['valor', 'amount', 'val', 'quantia', 'pago', 'recebido', 'trnamt', 'total', 'net_amount'];
    const typeKeywords = ['tipo', 'natureza', 'operacao', 'operação', 'sinal', 'deb/cred', 'd/c', 'debit/credit', 'entrada/saida', 'entrada/saída'];

    for (let i = 0; i < maxHeaderLines; i++) {
        const cols = splitCSVLine(lines[i], sep).map(c => c.trim().toLowerCase());
        
        let foundDate = -1;
        let foundDesc = -1;
        let foundAmount = -1;
        let foundType = -1;

        for (let colIdx = 0; colIdx < cols.length; colIdx++) {
            const colText = cols[colIdx];
            if (!colText) continue;

            if (foundDate === -1 && dateKeywords.some(kw => colText.includes(kw))) {
                foundDate = colIdx;
            }
            if (foundDesc === -1 && descKeywords.some(kw => colText.includes(kw))) {
                foundDesc = colIdx;
            }
            if (foundAmount === -1 && amountKeywords.some(kw => colText.includes(kw))) {
                foundAmount = colIdx;
            }
            if (foundType === -1 && typeKeywords.some(kw => colText.includes(kw))) {
                foundType = colIdx;
            }
        }

        // Se encontramos pelo menos Data e Valor, consideramos esta linha o cabeçalho
        if (foundDate !== -1 && foundAmount !== -1) {
            if (foundDesc === -1) {
                // Tenta achar qualquer coluna que não seja data, valor ou tipo para descrição
                for (let colIdx = 0; colIdx < cols.length; colIdx++) {
                    if (colIdx !== foundDate && colIdx !== foundAmount && colIdx !== foundType) {
                        foundDesc = colIdx;
                        break;
                    }
                }
                if (foundDesc === -1) foundDesc = 1;
            }
            return {
                colDate: foundDate,
                colDesc: foundDesc,
                colAmount: foundAmount,
                colType: foundType,
                skipRows: i + 1
            };
        }
    }

    return {
        colDate: 0,
        colDesc: 1,
        colAmount: 2,
        colType: -1,
        skipRows: 1
    };
}

// ---- Parser CSV ----
function parseCSV(text, colDate=0, colDesc=1, colAmount=2, separator=';', skipRows=1, colType=-1) {
    let sep = separator === 'tab' ? '\t' : separator;
    const lines = text.split(/\r\n|\r|\n/).filter(l => l.trim() !== '');
    
    // Auto-detect Mercado Pago format (robust to , or ; separators)
    const isMercadoPago = lines.some(l => l.includes('RELEASE_DATE') && l.includes('TRANSACTION_TYPE') && l.includes('TRANSACTION_NET_AMOUNT'));
    if (isMercadoPago) {
        const headerIdx = lines.findIndex(l => l.includes('RELEASE_DATE') && l.includes('TRANSACTION_TYPE'));
        const headerLine = headerIdx !== -1 ? lines[headerIdx] : '';
        sep = headerLine.includes(';') ? ';' : ',';
        colDate = 0;
        colDesc = 1;
        colAmount = 3;
        colType = -1;
        skipRows = headerIdx !== -1 ? headerIdx + 1 : 0;
    }

    const dataLines = lines.slice(skipRows);
    const transactions = [];

    for (const line of dataLines) {
        // Respeita campos entre aspas
        const cols = splitCSVLine(line, sep);
        if (cols.length <= Math.max(colDate, colDesc, colAmount)) continue;

        const dateStr  = (cols[colDate]  || '').replace(/"/g,'').trim();
        const descStr  = (cols[colDesc]  || '').replace(/"/g,'').trim();
        const amtStr   = (cols[colAmount]|| '').replace(/"/g,'').trim();

        if (!descStr && !amtStr) continue;

        // Pula linhas de cabeçalho comuns para evitar transações espúrias
        const dateClean = dateStr.toLowerCase();
        const descClean = descStr.toLowerCase();
        const amtClean = amtStr.toLowerCase();
        if (dateClean === 'data' || descClean === 'descrição' || descClean === 'descricao' || descClean === 'estabelecimento' || amtClean === 'valor' || amtClean === 'valor (r$)') {
            continue;
        }

        const amount = parseAmount(amtStr);
        if (amount === 0 && !descStr) continue;

        // Detecção de sufixo no valor (como 15,00D ou 200,00C)
        const amtCleaned = amtStr.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        let isDebitFromAmt = amtCleaned.endsWith('D') || amtCleaned.includes('DEBITO');
        let isCreditFromAmt = amtCleaned.endsWith('C') || amtCleaned.includes('CREDITO');

        // Detecção baseada na coluna de tipo opcional
        let isExpenseFromType = false;
        let isIncomeFromType = false;
        if (colType !== -1 && cols.length > colType) {
            const tVal = (cols[colType] || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (tVal.startsWith('d') || tVal.includes('deb') || tVal.includes('desp') || tVal.includes('sai') || tVal === '-') {
                isExpenseFromType = true;
            } else if (tVal.startsWith('c') || tVal.includes('cre') || tVal.includes('rec') || tVal.includes('ent') || tVal === '+') {
                isIncomeFromType = true;
            }
        }

        // Detecta sinal: se o valor vier como negativo na string original, ou for débito, é despesa
        const isNeg = /[\-\u2013\u2014\u2212]/.test(amtStr) || /\(/.test(amtStr) || isDebitFromAmt || isExpenseFromType;
        const isPos = isCreditFromAmt || isIncomeFromType;

        const cardPayment = isCardPayment(descStr);
        let txType = isNeg ? 'expense' : (isPos ? 'income' : 'income');

        // Força o tipo baseado na descrição (muito útil para Mercado Pago onde o sinal pode se perder)
        const dLow = descStr.toLowerCase();
        if (dLow.includes('enviado') || dLow.startsWith('pagamento') || dLow.includes('saque') || dLow.includes('compra')) {
            txType = 'expense';
        } else if (dLow.includes('recebido') || dLow.includes('rendimento') || dLow.includes('cashback')) {
            txType = 'income';
        }

        // Pagamento de fatura é sempre despesa (sai do dinheiro), nunca receita
        if (cardPayment) txType = 'expense';
        transactions.push({
            date:        parseDate(dateStr) || new Date(),
            description: descStr,
            amount:      amount,
            rawAmount:   txType === 'expense' ? -amount : amount,
            type:        txType,
            category:    cardPayment ? 'Pagamento de Fatura' : guessCategory(descStr),
            _isCardPayment: cardPayment,
        });
    }
    return transactions;
}

function splitCSVLine(line, sep) {
    const result = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            inQuotes = !inQuotes;
        } else if (ch === sep && !inQuotes) {
            result.push(current);
            current = '';
        } else {
            current += ch;
        }
    }
    result.push(current);
    return result;
}

// ---- Gera parcelas futuras a partir de um item que é 01/N ----
function expandInstallments(items) {
    const expanded = [];
    let futureCount = 0;

    for (const item of items) {
        expanded.push(item);
        const inst = item._installment;
        if (!inst) continue;
        // Só expande se for a primeira parcela
        if (inst.current !== 1) continue;

        for (let i = 2; i <= inst.total; i++) {
            const futureDate = new Date(item.date);
            futureDate.setMonth(futureDate.getMonth() + (i - 1));

            // Remove padrão de parcela da descrição e coloca novo
            const baseDesc = item.description.replace(/\b\d{1,3}\s*\/\s*\d{1,3}\b/g, '').trim();
            const futureDesc = `${baseDesc} ${String(i).padStart(2,'0')}/${String(inst.total).padStart(2,'0')}`;

            expanded.push({
                ...item,
                date:        futureDate,
                description: futureDesc,
                _isFuture:   true,
                _installment: { current: i, total: inst.total }
            });
            futureCount++;
        }
    }
    return { expanded, futureCount };
}

// ---- Processa itens brutos: detecta parcelas e expande ----
function processImportItems(rawItems) {
    // Anota parcelas em cada item
    const annotated = rawItems.map(item => {
        const inst = detectInstallmentPattern(item.description);
        return { ...item, _installment: inst };
    });
    return expandInstallments(annotated);
}

// ---- Mostra o modal de prévia ----
function showImportPreview(items, futureCount) {
    _parsedImportItems = items;
    _lastFutureCount = futureCount;

    const stepUpload  = document.getElementById('import-step-upload');
    const stepPreview = document.getElementById('import-step-preview');
    stepUpload.classList.add('hidden');
    stepPreview.classList.remove('hidden');

    // Pré-preenche cartão se veio do botão "Importar Fatura" da view de cartão
    if (window._pendingImportCard !== undefined) {
        const cardSelect = document.getElementById('import-card-select');
        const accountInput = document.getElementById('import-account-name');
        const creditCheck  = document.getElementById('import-is-credit-card');
        const newCardWrap = document.getElementById('import-new-card-wrap');
        
        let found = false;
        if (cardSelect) {
            for (let i = 0; i < cardSelect.options.length; i++) {
                if (cardSelect.options[i].value === window._pendingImportCard) {
                    cardSelect.selectedIndex = i;
                    found = true;
                    break;
                }
            }
        }
        
        if (found) {
            if (newCardWrap) newCardWrap.style.display = 'none';
        } else {
            if (cardSelect) cardSelect.value = '__new__';
            if (newCardWrap) newCardWrap.style.display = 'block';
            if (accountInput) accountInput.value = window._pendingImportCard;
        }
        
        if (creditCheck)  creditCheck.checked = true;
        window._pendingImportCard = undefined; // limpa após usar
    }

    const total = items.length;
    const installmentItems = items.filter(i => i._installment).length;
    document.getElementById('import-summary').textContent =
        `${total} lançamento(s) encontrado(s)` +
        (installmentItems > 0 ? ` · ${installmentItems} parcelado(s)` : '') +
        (futureCount > 0 ? ` · ${futureCount} parcela(s) futura(s) gerada(s)` : '');

    const infoEl = document.getElementById('import-installment-info');
    if (futureCount > 0) {
        infoEl.innerHTML = `<strong>💡 ${futureCount} parcela(s) futura(s) foram geradas automaticamente.</strong> Elas serão salvas nos meses correspondentes e aparecerão no dashboard ao navegar pelos meses.`;
        infoEl.parentElement.style.display = 'block';
    } else {
        infoEl.parentElement.style.display = 'none';
    }

    const tbody = document.getElementById('import-preview-body');

    tbody.innerHTML = items.map((item, idx) => {
        const dateStr = item.date.toLocaleDateString('pt-BR');
        const isExpense = item.type === 'expense';
        const amtClass = isExpense ? 'import-amount-negative' : 'import-amount-positive';
        const amtSign  = isExpense ? '- ' : '+ ';
        const instBadge = item._installment
            ? (item._isFuture
                ? `<span class="badge-future">Futura ${item._installment.current}/${item._installment.total}</span>`
                : `<span class="badge-installment">${item._installment.current}/${item._installment.total}</span>`)
            : '';
        const rowClass = item._isFuture ? 'is-installment' : '';
        const selectedCats = IMPORT_CATEGORIES.map(c =>
            `<option value="${c}" ${c === item.category ? 'selected' : ''}>${c}</option>`
        ).join('');

        // Type toggle button
        const typeBtn = isExpense
            ? `<button class="import-type-toggle expense" data-idx="${idx}" title="Clique para mudar para Receita">
                 <span class="type-icon">−</span> Despesa
               </button>`
            : `<button class="import-type-toggle income" data-idx="${idx}" title="Clique para mudar para Despesa">
                 <span class="type-icon">+</span> Receita
               </button>`;

        const isCredit = document.getElementById('import-is-credit-card')?.checked;
        const isCardPmt = item._isCardPayment;
        const isChecked = item.checked !== false && !(isCredit && isCardPmt);
        item.checked = isChecked; // sync back to data object

        let rowStyle = '';
        let rowTitle = '';
        if (isCredit && isCardPmt) {
            rowStyle = 'style="opacity: 0.5;"';
            rowTitle = 'title="Pagamentos de fatura são ignorados ao importar fatura de cartão para evitar duplicidade."';
        }

        return `<tr class="${rowClass}" data-idx="${idx}" ${rowStyle} ${rowTitle}>
            <td><input type="checkbox" class="import-row-check" data-idx="${idx}" ${isChecked ? 'checked' : ''}></td>
            <td>${typeBtn}</td>
            <td style="white-space:nowrap">${dateStr}</td>
            <td style="max-width:180px;word-break:break-word">${item.description} ${instBadge}</td>
            <td class="${amtClass}" style="white-space:nowrap" id="import-amt-${idx}">${amtSign}${formatCurrency(item.amount)}</td>
            <td>${item._installment ? `${item._installment.current}/${item._installment.total}` : '—'}</td>
            <td><select class="import-cat-select" data-idx="${idx}">${selectedCats}</select></td>
            <td>
                <button class="import-row-delete-btn" data-idx="${idx}" title="Excluir do preview">
                    <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
                </button>
            </td>
        </tr>`;
    }).join('');

    lucide.createIcons();

    // Checkbox "marcar todos"
    document.getElementById('import-check-all').onchange = (e) => {
        document.querySelectorAll('.import-row-check').forEach(cb => {
            cb.checked = e.target.checked;
            const idx = parseInt(cb.dataset.idx);
            _parsedImportItems[idx].checked = e.target.checked;
        });
    };

    // Monitora clicks em checkboxes individuais para salvar no array
    document.querySelectorAll('.import-row-check').forEach(cb => {
        cb.onchange = (e) => {
            const idx = parseInt(cb.dataset.idx);
            _parsedImportItems[idx].checked = cb.checked;
        };
    });

    // Clique para excluir linha
    document.querySelectorAll('.import-row-delete-btn').forEach(btn => {
        btn.onclick = () => {
            const idx = parseInt(btn.dataset.idx);
            _parsedImportItems.splice(idx, 1);
            const futureCount = _parsedImportItems.filter(i => i._isFuture).length;
            showImportPreview(_parsedImportItems, futureCount);
        };
    });

    // Toggle de tipo por linha (+/-)
    document.querySelectorAll('.import-type-toggle').forEach(btn => {
        btn.onclick = () => {
            const idx = parseInt(btn.dataset.idx);
            const item = _parsedImportItems[idx];
            item.type = item.type === 'expense' ? 'income' : 'expense';

            // Atualiza o botão visualmente
            const isNowExpense = item.type === 'expense';
            btn.className = `import-type-toggle ${item.type}`;
            btn.title = isNowExpense ? 'Clique para mudar para Receita' : 'Clique para mudar para Despesa';
            btn.innerHTML = isNowExpense
                ? `<span class="type-icon">−</span> Despesa`
                : `<span class="type-icon">+</span> Receita`;

            // Atualiza a célula de valor
            const amtCell = document.getElementById(`import-amt-${idx}`);
            if (amtCell) {
                amtCell.className = isNowExpense ? 'import-amount-negative' : 'import-amount-positive';
                amtCell.textContent = (isNowExpense ? '- ' : '+ ') + formatCurrency(item.amount);
            }
        };
    });

    // Atualiza categoria no item quando muda o select
    document.querySelectorAll('.import-cat-select').forEach(sel => {
        sel.onchange = (e) => {
            const idx = parseInt(e.target.dataset.idx);
            _parsedImportItems[idx].category = e.target.value;
        };
    });
}

// ---- Gera checksum simples para detectar duplicatas ----
function txChecksum(dateStr, description, amount) {
    // Normaliza: remove espaços extras, lowercase, arredonda centavos
    const d = (dateStr || '').split('T')[0];
    const desc = (description || '').toLowerCase().replace(/\s+/g, ' ').trim()
        .replace(/\s*\[imp:[^\]]+\]/gi, '') // remove batch tags de importações anteriores
        .replace(/\s*\[conta:[^\]]+\]/gi, '') // remove tags de conta para o checksum base
        .replace(/\s*\[cartã?o\]/gi, ''); // remove tags [Cartão] ou [Cartao] para o checksum base
    const amt = Math.round(Number(amount) * 100);
    return `${d}|${desc}|${amt}`;
}

// ---- Confirma e salva os itens selecionados ----
async function confirmImport() {
    const checkboxes = document.querySelectorAll('.import-row-check');
    const selected = [];
    checkboxes.forEach(cb => {
        if (cb.checked) {
            const idx = parseInt(cb.dataset.idx);
            selected.push(_parsedImportItems[idx]);
        }
    });

    if (selected.length === 0) {
        alert('Selecione ao menos um lançamento para importar.');
        return;
    }

    const btn = document.getElementById('btn-import-confirm');
    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader" class="spin"></i> Verificando duplicatas...';
    lucide.createIcons();

    // ---- Verificação de duplicatas ----
    let finalSelected = selected; // default: usa todos se a verificação falhar
    try {
        const existingTxs = await db.getTransactions(true); // force refresh
        const existingChecksums = new Set();
        existingTxs.forEach(t => {
            const dateStr = t.date ? new Date(t.date).toISOString() : '';
            existingChecksums.add(txChecksum(dateStr, t.description, t.amount));
        });

        const newSelected = [];
        const duplicateCount = [];
        for (const item of selected) {
            const dateStr = item.date instanceof Date ? item.date.toISOString() : item.date;
            const cs = txChecksum(dateStr, item.description, item.amount);
            
            let isDuplicate = existingChecksums.has(cs);
            
            // Especial para Pagamento de Fatura (evitar duplicado manual vs importado)
            if (!isDuplicate && item._isCardPayment) {
                const itemDate = new Date(item.date);
                const isDupPayment = existingTxs.some(t => {
                    if (t.category !== 'Pagamento de Fatura') return false;
                    // Mesmo valor (tolerância de R$ 0.01)
                    if (Math.abs(t.amount - item.amount) > 0.01) return false;
                    // Diferença de datas menor ou igual a 5 dias
                    const tDate = new Date(t.date);
                    const diffDays = Math.abs(tDate - itemDate) / (1000 * 60 * 60 * 24);
                    return diffDays <= 5;
                });
                if (isDupPayment) {
                    isDuplicate = true;
                }
            }
            
            if (isDuplicate) {
                duplicateCount.push(item.description);
            } else {
                newSelected.push(item);
                existingChecksums.add(cs);
            }
        }

        if (duplicateCount.length > 0 && newSelected.length === 0) {
            btn.disabled = false;
            btn.innerHTML = '✅ Salvar Selecionados';
            alert(`⚠️ Todos os ${duplicateCount.length} lançamento(s) selecionados já foram importados anteriormente!\n\nNenhuma transação nova para importar.`);
            return;
        }

        if (duplicateCount.length > 0) {
            const proceed = confirm(`⚠️ ${duplicateCount.length} lançamento(s) já existem e serão ignorados:\n\n${duplicateCount.slice(0, 5).join('\n')}${duplicateCount.length > 5 ? '\n... e mais ' + (duplicateCount.length - 5) : ''}\n\nDeseja continuar importando os ${newSelected.length} lançamento(s) novos?`);
            if (!proceed) {
                btn.disabled = false;
                btn.innerHTML = '✅ Salvar Selecionados';
                return;
            }
        }

        // Usa apenas os não-duplicados
        finalSelected = newSelected.length > 0 ? newSelected : selected;
    } catch (dupError) {
        console.warn('Erro ao verificar duplicatas, prosseguindo com importação:', dupError);
    }

    btn.innerHTML = '<i data-lucide="loader" class="spin"></i> Salvando...';
    lucide.createIcons();

    // Unique Batch ID: imp-[timestamp]-[random]
    const importBatchId = `imp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const cardSelect = document.getElementById('import-card-select');
    const cardSelectVal = cardSelect ? cardSelect.value : '';
    let accountName = '';
    if (cardSelectVal === '__new__') {
        accountName = (document.getElementById('import-account-name') || {}).value?.trim() || '';
    } else if (cardSelectVal) {
        accountName = cardSelectVal;
    }
    const accountTag = accountName ? ` [Conta: ${accountName}]` : '';
    
    // Auto-detect if selected account is a credit card from option attribute, or if checkbox is checked
    const selectedOption = cardSelect ? cardSelect.selectedOptions[0] : null;
    const isCreditCard = document.getElementById('import-is-credit-card').checked || (selectedOption && selectedOption.dataset.isCard === 'true');
    const cardTag = isCreditCard ? ' [Cartão]' : '';

    try {
        const masterConfig = await db.getMaster();
        const cardNames = (masterConfig && masterConfig.cards || []).map(c => c.name);

        // Adjust card payment amounts to ensure correct sign and type
        let adjusted = finalSelected;
        if (isCreditCard) {
            // Ignora pagamento de fatura se estiver importando fatura do cartão
            adjusted = adjusted.filter(item => !item._isCardPayment);
        } else {
            adjusted = adjusted.map(item => {
                if (item._isCardPayment) {
                    const amt = Math.abs(item.amount);
                    return { ...item, amount: amt, type: 'expense', category: 'Pagamento de Fatura' };
                }
                return item;
            });
        }
        // Monta a lista de transações com o batch ID e conta
        const items = adjusted.map(item => {
            // Se o usuário marcou como cartão de crédito, garantir categoria correta
            // para que isCardTransaction exclua do saldo em dinheiro
            let category = item.category;
            if (isCreditCard && !item._isCardPayment) {
                category = 'Cartão de Crédito';
            }

            // Auto-detectar conta/cartão para pagamento de fatura se veio de conta corrente
            let itemAccountTag = accountTag;
            let itemCardTag = cardTag;
            if (!isCreditCard && item._isCardPayment) {
                let detectedCard = '';
                const lowerDesc = item.description.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                for (const card of cardNames) {
                    const normalizedCard = card.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                    if (lowerDesc.includes(normalizedCard)) {
                        detectedCard = card;
                        break;
                    }
                }
                if (!detectedCard && cardNames.length === 1) {
                    detectedCard = cardNames[0];
                }
                if (detectedCard) {
                    itemAccountTag = ` [Conta: ${detectedCard}]`;
                    itemCardTag = ' [Cartão]';
                }
            }

            return {
                date:        item.date instanceof Date ? item.date.toISOString() : item.date,
                description: `${item.description}${itemAccountTag}${itemCardTag} [IMP:${importBatchId}]`,
                amount:      item.amount,
                type:        item.type,
                category,
            };
        });

        // Insert em lote — uma única chamada ao Supabase
        const { savedCount, errorCount, errorMsg } = await db.addTransactionBatch(items);

        btn.disabled = false;
        btn.innerHTML = '✅ Salvar Selecionados';

        if (errorCount > 0) {
            alert(`${savedCount} lançamento(s) salvos com sucesso. ${errorCount} falharam.\n\nErro: ${errorMsg || 'Verifique o console para detalhes.'}`);
        } else {
            alert(`✅ ${savedCount} lançamento(s) importados com sucesso!`);
        }
    } catch(e) {
        console.error('Erro fatal ao importar:', e);
        btn.disabled = false;
        btn.innerHTML = '✅ Salvar Selecionados';
        alert(`Erro ao importar: ${e.message || JSON.stringify(e)}`);
    }

    document.getElementById('modal-import').classList.remove('active');
    await renderDashboard();
}

// ---- Abre o modal de importação pré-configurado para um cartão específico ----
async function openImportForCard(cardName) {
    // Reseta o modal para o estado inicial
    document.getElementById('import-step-upload').classList.remove('hidden');
    document.getElementById('import-step-preview').classList.add('hidden');
    document.getElementById('csv-config').classList.add('hidden');
    _lastFileText = '';
    _lastFileType = '';
    _parsedImportItems = [];

    // Reset card/account inputs
    const cardSelect = document.getElementById('import-card-select');
    if (cardSelect) cardSelect.value = '';
    const newCardWrap = document.getElementById('import-new-card-wrap');
    if (newCardWrap) newCardWrap.style.display = 'none';
    const accountInput = document.getElementById('import-account-name');
    if (accountInput) accountInput.value = '';
    const isCreditCard = document.getElementById('import-is-credit-card');
    if (isCreditCard) isCreditCard.checked = false;

    // Popula cartões e contas para garantir dados atualizados
    await populateCardsAndAccountsOptions();

    // Abre o modal
    const modal = document.getElementById('modal-import');
    modal.classList.add('active');
    renderImportHistory();
    lucide.createIcons();

    // Após o modal abrir, pré-preenche o nome do cartão e marca como fatura de cartão
    // (os campos ficam no step-preview, mas já deixamos prontos para quando aparecer)
    window._pendingImportCard = cardName || '';
}

// ---- Setup do botão e modal de importação ----
function setupImportBtn() {
    const importBtn   = document.getElementById('import-btn');
    const fileInput   = document.getElementById('file-import-input');
    const modal       = document.getElementById('modal-import');
    const dropzone    = document.getElementById('import-dropzone');
    const backBtn     = document.getElementById('btn-import-back');
    const confirmBtn  = document.getElementById('btn-import-confirm');
    const reparseBtn  = document.getElementById('btn-reparse-csv');

    if (!importBtn) return;

    // Abre o modal ao clicar no botão da barra
    importBtn.onclick = async () => {
        // Reseta o modal para o estado inicial
        document.getElementById('import-step-upload').classList.remove('hidden');
        document.getElementById('import-step-preview').classList.add('hidden');
        document.getElementById('csv-config').classList.add('hidden');
        _lastFileText = '';
        _lastFileType = '';
        _parsedImportItems = [];

        // Reset card/account inputs
        const cardSelect = document.getElementById('import-card-select');
        if (cardSelect) cardSelect.value = '';
        const newCardWrap = document.getElementById('import-new-card-wrap');
        if (newCardWrap) newCardWrap.style.display = 'none';
        const accountInput = document.getElementById('import-account-name');
        if (accountInput) accountInput.value = '';
        const isCreditCard = document.getElementById('import-is-credit-card');
        if (isCreditCard) isCreditCard.checked = false;

        // Popula cartões e contas para garantir dados atualizados
        await populateCardsAndAccountsOptions();

        modal.classList.add('active');
        renderImportHistory();
        lucide.createIcons();
    };

    // Setup change listener for import-card-select
    const importCardSelect = document.getElementById('import-card-select');
    if (importCardSelect) {
        importCardSelect.onchange = (e) => {
            const selectedOption = e.target.selectedOptions[0];
            const isNew = e.target.value === '__new__';
            const isCard = selectedOption && selectedOption.dataset.isCard === 'true';
            
            const newCardWrap = document.getElementById('import-new-card-wrap');
            if (newCardWrap) {
                newCardWrap.style.display = isNew ? 'block' : 'none';
            }
            
            const isCreditCard = document.getElementById('import-is-credit-card');
            if (isCreditCard) {
                if (e.target.value === '') {
                    // Default or sem vincular
                } else if (isNew) {
                    // Let user decide
                } else {
                    isCreditCard.checked = isCard;
                    isCreditCard.dispatchEvent(new Event('change'));
                }
            }
        };
    }

    const isCreditCardCheck = document.getElementById('import-is-credit-card');
    if (isCreditCardCheck) {
        isCreditCardCheck.onchange = () => {
            const isCredit = isCreditCardCheck.checked;
            document.querySelectorAll('.import-row-check').forEach(cb => {
                const idx = parseInt(cb.dataset.idx);
                const item = _parsedImportItems[idx];
                if (item && item._isCardPayment) {
                    cb.checked = !isCredit;
                    item.checked = !isCredit;
                    const row = cb.closest('tr');
                    if (row) {
                        if (isCredit) {
                            row.style.opacity = '0.5';
                            row.title = "Pagamentos de fatura são ignorados ao importar fatura de cartão para evitar duplicidade.";
                        } else {
                            row.style.opacity = '1';
                            row.title = "";
                        }
                    }
                }
            });
        };
    }

    // Clique na dropzone abre o seletor de arquivo
    dropzone.onclick = () => fileInput.click();

    // Drag & drop
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('drag-over');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('drag-over');
        const file = e.dataTransfer.files[0];
        if (file) processFile(file);
    });

    // Seletor de arquivo nativo
    fileInput.onchange = (e) => {
        const file = e.target.files[0];
        if (file) processFile(file);
        fileInput.value = ''; // reseta para permitir reimportar o mesmo arquivo
    };

    // Botão "Reler CSV" com novas configurações de colunas
    if (reparseBtn) {
        reparseBtn.onclick = () => {
            if (!_lastFileText || _lastFileType !== 'csv') return;
            const sep       = document.getElementById('csv-separator').value;
            const skip      = parseInt(document.getElementById('csv-skip-rows').value) || 0;
            const colDate   = parseInt(document.getElementById('csv-col-date').value) || 0;
            const colDesc   = parseInt(document.getElementById('csv-col-desc').value) || 1;
            const colAmount = parseInt(document.getElementById('csv-col-amount').value) || 2;
            const colTypeVal = document.getElementById('csv-col-type');
            const colType   = colTypeVal ? parseInt(colTypeVal.value) : -1;
            const raw = parseCSV(_lastFileText, colDate, colDesc, colAmount, sep, skip, colType);
            if (raw.length === 0) {
                alert('Nenhum dado reconhecido com essas configurações. Verifique as colunas e o separador.');
                return;
            }
            const { expanded, futureCount } = processImportItems(raw);
            showImportPreview(expanded, futureCount);
        };
    }

    const btnInvert = document.getElementById('btn-invert-signs');
    if (btnInvert) {
        btnInvert.onclick = () => {
            _parsedImportItems = _parsedImportItems.map(item => ({
                ...item,
                type: item.type === 'income' ? 'expense' : 'income'
            }));
            showImportPreview(_parsedImportItems, _lastFutureCount);
        };
    }

    // Voltar para upload
    if (backBtn) {
        backBtn.onclick = () => {
            document.getElementById('import-step-preview').classList.add('hidden');
            document.getElementById('import-step-upload').classList.remove('hidden');
        };
    }

    // Confirmar importação
    if (confirmBtn) {
        confirmBtn.onclick = confirmImport;
    }
}

// ---- Lê e processa o arquivo selecionado ----
// ---- Lê e processa o arquivo selecionado ----
function processFile(file) {
    const name = file.name.toLowerCase();
    const isCSV = name.endsWith('.csv');
    const isOFX = name.endsWith('.ofx') || name.endsWith('.ofc');

    if (!isCSV && !isOFX) {
        alert('Formato não suportado. Use arquivos .csv, .ofx ou .ofc.');
        return;
    }

    // Tenta ler com diferentes encodings sequencialmente
    const encodings = ['UTF-8', 'ISO-8859-1', 'windows-1252'];
    let attempt = 0;
    function tryReadFile(encoding) {
        const reader = new FileReader();
        reader.onload = (e) => {
            let text = e.target.result;
            // Detecta caractere de substituição para UTF-8
            if (encoding === 'UTF-8' && text.includes('\uFFFD')) {
                console.warn('UTF-8 falhou, tentando próximo encoding...');
                attempt++;
                if (attempt < encodings.length) {
                    tryReadFile(encodings[attempt]);
                }
                return;
            }
            // Se ainda houver caracteres de substituição, tente próximo encoding
            if ((encoding === 'ISO-8859-1' || encoding === 'windows-1252') && text.includes('\uFFFD')) {
                console.warn(`${encoding} ainda contém caracteres inválidos, tentando próximo encoding...`);
                attempt++;
                if (attempt < encodings.length) {
                    tryReadFile(encodings[attempt]);
                }
                return;
            }

            _lastFileText = text;
            _lastFileType = isCSV ? 'csv' : 'ofx';

            let rawItems = [];
            if (isOFX) {
                rawItems = parseOFX(text);
                document.getElementById('csv-config').classList.add('hidden');
            } else {
                try {
                    // Detecta separador automaticamente analisando as primeiras linhas
                    const lines = text.split(/\r\n|\r|\n/).slice(0, 5);
                    let semicolons = 0, commas = 0, tabs = 0;
                    for (const line of lines) {
                        semicolons += (line.match(/;/g) || []).length;
                        commas += (line.match(/,/g) || []).length;
                        tabs += (line.match(/\t/g) || []).length;
                    }
                    let autoSep = ';';
                    if (tabs > semicolons && tabs > commas) autoSep = '\t';
                    else if (commas > semicolons && commas > tabs) autoSep = ',';

                    document.getElementById('csv-separator').value = autoSep;
                    document.getElementById('csv-config').classList.remove('hidden');

                    // Auto detect columns
                    const detected = detectCSVColumns(text, autoSep);
                    document.getElementById('csv-col-date').value = detected.colDate;
                    document.getElementById('csv-col-desc').value = detected.colDesc;
                    document.getElementById('csv-col-amount').value = detected.colAmount;
                    const colTypeInput = document.getElementById('csv-col-type');
                    if (colTypeInput) colTypeInput.value = detected.colType;
                    document.getElementById('csv-skip-rows').value = detected.skipRows;

                    rawItems = parseCSV(text, detected.colDate, detected.colDesc, detected.colAmount, autoSep, detected.skipRows, detected.colType);
                } catch (err) {
                    console.error('Erro ao analisar arquivo CSV:', err);
                    alert('Erro ao analisar arquivo CSV: ' + err.message);
                    return;
                }
            }

            if (rawItems.length === 0) {
                alert('Nenhuma transação encontrada no arquivo.\n\nDica: Se for CSV, verifique o separador e as colunas abaixo e clique em "Reler Arquivo".');
                if (isCSV) document.getElementById('csv-config').classList.remove('hidden');
                return;
            }

            const { expanded, futureCount } = processImportItems(rawItems);
            showImportPreview(expanded, futureCount);
        };
        reader.onerror = () => alert('Erro ao ler o arquivo. Tente novamente.');
        reader.readAsText(file, encoding);
    }
    tryReadFile(encodings[attempt]);
}

// ---- Histórico de Importações Recentes e Exclusão em Lote ----
async function renderImportHistory() {
    const historyList = document.getElementById('import-history-list');
    if (!historyList) return;

    historyList.innerHTML = '<p style="color: var(--text-muted); font-size: 0.8rem; text-align:center; padding: 0.5rem;"><i data-lucide="loader" class="spin" style="width:14px;height:14px;vertical-align:middle;margin-right:4px"></i> Carregando histórico...</p>';
    lucide.createIcons();

    try {
        const allTxs = await db.getTransactions();
        const importGroups = {};

        // Agrupa transações pelo ID do lote de importação
        allTxs.forEach(t => {
            if (t.description) {
                const match = t.description.match(/\[IMP:(imp-\d+-[^\]]+)\]/);
                if (match) {
                    const batchId = match[1];
                    if (!importGroups[batchId]) {
                        importGroups[batchId] = {
                            batchId: batchId,
                            timestamp: parseInt(batchId.split('-')[1]) || 0,
                            txs: []
                        };
                    }
                    importGroups[batchId].txs.push(t);
                }
            }
        });

        // Ordena por data decrescente (mais recente primeiro)
        const sortedGroups = Object.values(importGroups).sort((a, b) => b.timestamp - a.timestamp);

        if (sortedGroups.length === 0) {
            historyList.innerHTML = '<p style="color: var(--text-muted); font-size: 0.8rem; text-align:center; padding: 1rem;">Nenhuma importação encontrada no histórico.</p>';
            return;
        }

        historyList.innerHTML = sortedGroups.map(group => {
            const date = new Date(group.timestamp);
            const dateStr = isNaN(date.getTime()) 
                ? 'Data desconhecida' 
                : date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
            
            const count = group.txs.length;
            const totalAmount = group.txs.reduce((sum, t) => sum + t.amount, 0);

            return `
            <div class="import-history-item" style="display:flex; justify-content:space-between; align-items:center; padding: 0.6rem 0.75rem; background: rgba(255,255,255,0.02); border-radius: 12px; border: 1px solid rgba(255,255,255,0.05); font-size: 0.85rem; margin-bottom: 0.25rem;">
                <div>
                    <span style="font-weight: 600; color: var(--text-primary);">${dateStr}</span>
                    <div style="font-size: 0.75rem; color: var(--text-secondary); margin-top: 2px;">
                        ${count} lançamento(s) · Total: <strong style="color:var(--accent-red)">${formatCurrency(totalAmount)}</strong>
                    </div>
                </div>
                <button class="btn-delete-import" data-batch="${group.batchId}" data-date="${dateStr}" data-count="${count}" style="background:none; border:none; color:var(--accent-red); cursor:pointer; padding: 6px; border-radius: 8px; display:flex; align-items:center; justify-content:center; transition: all 0.2s;" onmouseover="this.style.background='rgba(244,63,94,0.1)'" onmouseout="this.style.background='none'">
                    <i data-lucide="trash-2" style="width:16px;height:16px;"></i>
                </button>
            </div>
            `;
        }).join('');

        lucide.createIcons();

        // Hook dos eventos de clique para exclusão
        document.querySelectorAll('.btn-delete-import').forEach(btn => {
            btn.onclick = async (e) => {
                const targetBtn = e.currentTarget;
                const batchId = targetBtn.dataset.batch;
                const dateStr = targetBtn.dataset.date;
                const count = targetBtn.dataset.count;

                if (confirm(`⚠️ ATENÇÃO: Deseja apagar todos os ${count} lançamentos da importação feita em ${dateStr}?\n\nEsta ação removerá permanentemente estes registros.`)) {
                    targetBtn.disabled = true;
                    targetBtn.innerHTML = '<i data-lucide="loader" class="spin" style="width:16px;height:16px;"></i>';
                    lucide.createIcons();

                    const txsToDelete = importGroups[batchId].txs;
                    let deletedCount = 0;
                    let errorCount = 0;

                    for (const t of txsToDelete) {
                        try {
                            await db.deleteTransaction(t.id);
                            deletedCount++;
                        } catch (err) {
                            console.error('Erro ao deletar transação da importação:', err);
                            errorCount++;
                        }
                    }

                    if (errorCount > 0) {
                        alert(`${deletedCount} lançamentos foram excluídos. ${errorCount} falharam.`);
                    } else {
                        alert(`✅ Importação de ${dateStr} excluída com sucesso (${deletedCount} lançamentos removidos)!`);
                    }

                    await renderDashboard();
                    await renderImportHistory();
                }
            };
        });
    } catch (err) {
        console.error('Erro ao carregar histórico de importação:', err);
        historyList.innerHTML = '<p style="color: var(--accent-red); font-size: 0.8rem; text-align:center; padding: 0.5rem;">Erro ao carregar histórico.</p>';
    }
}

// ============ IN-APP AI CHAT ============
function setupAIChat() {
    const chatBtn    = document.getElementById('ai-chat-btn');
    const modal      = document.getElementById('modal-ai-chat');
    const messagesEl = document.getElementById('ai-chat-messages');
    const inputEl    = document.getElementById('ai-chat-input');
    const sendBtn    = document.getElementById('ai-chat-send');
    if (!chatBtn || !modal) return;

    // Keys for LocalStorage persistence and rate limiting — scoped per family to prevent data leaks
    const _session = JSON.parse(localStorage.getItem('fam_session') || 'null');
    const _familyId = (_session && _session.familyId) ? _session.familyId.replace(/[^a-zA-Z0-9_@.-]/g, '_') : 'default';
    const HISTORY_KEY     = `fam_ai_chat_history_${_familyId}`;
    const LAST_ACTIVE_KEY = `fam_ai_chat_last_active_${_familyId}`;
    const TIMESTAMPS_KEY  = `fam_ai_msg_timestamps_${_familyId}`;

    let chatHistory = [];
    let financialContext = null;
    let statsInterval = null;

    // Clean old history if inactive for > 30 minutes
    function checkExpiration() {
        const lastActive = localStorage.getItem(LAST_ACTIVE_KEY);
        if (lastActive) {
            const diff = Date.now() - Number(lastActive);
            if (diff > 30 * 60 * 1000) {
                localStorage.removeItem(HISTORY_KEY);
                localStorage.removeItem(LAST_ACTIVE_KEY);
                chatHistory = [];
                resetChatUI();
            } else {
                try {
                    const saved = localStorage.getItem(HISTORY_KEY);
                    if (saved) {
                        chatHistory = JSON.parse(saved);
                        renderHistoryFromStorage();
                    } else {
                        resetChatUI();
                    }
                } catch (e) {
                    console.error("Error loading chat history:", e);
                    resetChatUI();
                }
            }
        } else {
            resetChatUI();
        }
    }

    function resetChatUI() {
        chatHistory = [];
        messagesEl.innerHTML = `
            <div class="ai-msg ai-msg-bot">
                <div class="ai-msg-avatar">✨</div>
                <div class="ai-msg-bubble">
                    Olá! 👋 Sou seu assistente financeiro. Posso:<br><br>
                    💸 <strong>Registrar lançamentos</strong> — "Gastei 50 no mercado"<br>
                    📊 <strong>Mostrar relatórios</strong> — "Resumo do mês"<br>
                    💰 <strong>Mostrar saldo</strong> — "Qual meu saldo?"<br>
                    💳 <strong>Ver fatura</strong> — "Quanto devo no cartão do Luis?"<br>
                    💡 <strong>Dar dicas</strong> — "Como posso economizar?"
                </div>
            </div>
        `;
    }

    function renderHistoryFromStorage() {
        messagesEl.innerHTML = '';
        if (chatHistory.length === 0) {
            resetChatUI();
            return;
        }
        chatHistory.forEach(m => {
            addMessage(m.role === 'assistant' ? 'bot' : 'user', m.content, null, false);
        });
    }

    function saveHistoryToStorage() {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(chatHistory));
        localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    }

    // Rate Limit & UI Countdown update
    function updateStatsBar() {
        // If modal was closed, stop interval updates
        if (!modal.classList.contains('active')) {
            if (statsInterval) {
                clearInterval(statsInterval);
                statsInterval = null;
            }
            return;
        }

        const now = Date.now();
        
        // 1. Inactivity Countdown (30 minutes since last active)
        const clearTimerEl = document.getElementById('ai-clear-timer');
        const lastActive = localStorage.getItem(LAST_ACTIVE_KEY);
        if (lastActive && chatHistory.length > 0) {
            const elapsed = now - Number(lastActive);
            const remaining = Math.max(0, 30 * 60 * 1000 - elapsed);
            if (remaining === 0) {
                checkExpiration();
            } else {
                const mins = Math.ceil(remaining / 60000);
                if (clearTimerEl) {
                    clearTimerEl.innerHTML = `<i data-lucide="clock" style="width:12px;height:12px;vertical-align:middle;margin-right:2px;display:inline-block;"></i>Limpa em ${mins} min`;
                }
            }
        } else {
            if (clearTimerEl) {
                clearTimerEl.innerHTML = `<i data-lucide="clock" style="width:12px;height:12px;vertical-align:middle;margin-right:2px;display:inline-block;"></i>Inativo`;
            }
        }

        // 2. Count messages in last 1 minute and last 1 hour
        let timestamps = [];
        try {
            const savedTimestamps = localStorage.getItem(TIMESTAMPS_KEY);
            if (savedTimestamps) {
                timestamps = JSON.parse(savedTimestamps);
            }
        } catch (e) {}

        // Prune older than 1 hour
        timestamps = timestamps.filter(t => now - t < 3600 * 1000);
        localStorage.setItem(TIMESTAMPS_KEY, JSON.stringify(timestamps));

        const count1h = timestamps.length;
        const count1m = timestamps.filter(t => now - t < 60 * 1000).length;

        const counterEl = document.getElementById('ai-msg-counter');
        if (counterEl) {
            counterEl.innerHTML = `<i data-lucide="message-square" style="width:12px;height:12px;vertical-align:middle;margin-right:2px;display:inline-block;"></i>${count1h}/60 (hora) • ${count1m}/5 (min)`;
            
            // Highlight color limits
            if (count1h >= 60 || count1m >= 5) {
                counterEl.style.color = 'var(--accent-red)';
            } else if (count1h >= 50 || count1m >= 4) {
                counterEl.style.color = 'var(--accent-orange)';
            } else {
                counterEl.style.color = '#a78bfa';
            }
        }
        
        lucide.createIcons();
    }

    function checkRateLimitsAndBlock() {
        const now = Date.now();
        let timestamps = [];
        try {
            const savedTimestamps = localStorage.getItem(TIMESTAMPS_KEY);
            if (savedTimestamps) {
                timestamps = JSON.parse(savedTimestamps);
            }
        } catch (e) {}

        timestamps = timestamps.filter(t => now - t < 3600 * 1000);
        const count1h = timestamps.length;
        const count1m = timestamps.filter(t => now - t < 60 * 1000).length;

        if (count1m >= 5) {
            addMessage('bot', '⚠️ **Limite por minuto excedido:** Você pode enviar no máximo **5 mensagens por minuto**. Aguarde um momento.', null, false);
            return false;
        }

        if (count1h >= 60) {
            addMessage('bot', '⚠️ **Limite por hora excedido:** Você pode enviar no máximo **60 mensagens por hora** no assistente gratuito. Aguarde.', null, false);
            return false;
        }

        timestamps.push(now);
        localStorage.setItem(TIMESTAMPS_KEY, JSON.stringify(timestamps));
        localStorage.setItem(LAST_ACTIVE_KEY, String(now));
        updateStatsBar();
        return true;
    }

    // Run expiration clean check and update counts on load
    checkExpiration();
    updateStatsBar();

    // Collect live financial context — called before every message for accuracy
    async function loadContext() {
        try {
            // Force fresh data from server every time (forceRefresh=true em ambos)
            const [allTxs, master] = await Promise.all([db.getTransactions(true), db.getMaster(true)]);

            // Sempre usa o mês/ano do dashboard principal — nunca da view ativa
            // Isso garante que a IA sempre veja os dados do período selecionado pelo usuário no dashboard
            let m = typeof dashMonth !== 'undefined' ? dashMonth : new Date().getMonth();
            let y = typeof dashYear  !== 'undefined' ? dashYear  : new Date().getFullYear();

            const txs = allTxs.filter(t => {
                const d = new Date(t.date);
                return d.getMonth() === Number(m) && d.getFullYear() === Number(y);
            });
            const prevTxs = allTxs.filter(t => {
                const d = new Date(t.date);
                return d.getFullYear() < Number(y) || (d.getFullYear() === Number(y) && d.getMonth() < Number(m));
            });

            const isValeT = t => t.category === 'Vale Alimentação' || (t.description && t.description.includes(' [VA]'));
            const cardNames = (master && master.cards || []).map(c => c.name.toLowerCase().trim());
            const isCardT = t => isCardTransaction(t, cardNames);
            const isExcl  = t => t.category !== 'Pagamento de Fatura' && isCardT(t);

            const cashInc = txs.filter(t => !isValeT(t) && !isExcl(t) && t.type === 'income' && t.category !== 'Pagamento de Fatura').reduce((s,t)=>s+t.amount,0);
            const cashExp = txs.filter(t => !isValeT(t) && !isExcl(t) && (t.type === 'expense' || t.category === 'Pagamento de Fatura')).reduce((s,t)=>s+t.amount,0);
            const balance = cashInc - cashExp;

            const valeInc     = txs.filter(isValeT).filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
            const valeExp     = txs.filter(isValeT).filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);
            const valeBalance = valeInc - valeExp;

            const totalInc = txs.filter(t=>t.type==='income' && t.category !== 'Pagamento de Fatura').reduce((s,t)=>s+t.amount,0);
            const totalExp = txs.filter(t=>t.type==='expense' && t.category !== 'Pagamento de Fatura').reduce((s,t)=>s+t.amount,0);

            // Card balance (total owed across all months up to current)
            const accumAllTxs = allTxs.filter(t => {
                const d = new Date(t.date);
                return d.getFullYear() < Number(y) || (d.getFullYear() === Number(y) && d.getMonth() <= Number(m));
            });
            const cardAccumExp = accumAllTxs.filter(t => isCardT(t) && t.type === 'expense' && t.category !== 'Pagamento de Fatura').reduce((s,t)=>s+t.amount,0);
            const cardAccumPay = accumAllTxs.filter(t => t.category === 'Pagamento de Fatura' || (isCardT(t) && t.type === 'income')).reduce((s,t)=>s+t.amount,0);
            const cardBalance  = cardAccumExp - cardAccumPay; // positive = still owes

            const pCI = prevTxs.filter(t=>!isValeT(t)&&!isExcl(t)&&t.type==='income'&&t.category!=='Pagamento de Fatura').reduce((s,t)=>s+t.amount,0);
            const pCE = prevTxs.filter(t=>!isValeT(t)&&!isExcl(t)&&(t.type==='expense'||t.category==='Pagamento de Fatura')).reduce((s,t)=>s+t.amount,0);
            const accumulated = (pCI - pCE) + balance;

            // Calculate top categories
            const catMap = {};
            txs.filter(t=>t.type==='expense' && t.category !== 'Pagamento de Fatura').forEach(t=>catMap[t.category]=(catMap[t.category]||0)+t.amount);
            const topCategories = Object.entries(catMap).sort((a,b)=>b[1]-a[1]);

            // Card-level breakdown for AI context
            const cardDisplayNames = (master.cards || []).map(c => c.name);
            const cardBreakdown = cardDisplayNames.map(name => {
                const cTxs = accumAllTxs.filter(t => {
                    const m2 = (t.description || '').match(/\[conta:\s*([^\]]+)\]/i);
                    return m2 && m2[1].trim().toLowerCase() === name.toLowerCase();
                });
                const exp = cTxs.filter(t=>t.type==='expense'&&t.category!=='Pagamento de Fatura').reduce((s,t)=>s+t.amount,0);
                const pay = cTxs.filter(t=>t.category==='Pagamento de Fatura'||t.type==='income').reduce((s,t)=>s+t.amount,0);
                return { name, owes: Math.max(0, exp - pay) };
            }).filter(c => c.owes > 0 || cardDisplayNames.length <= 3);

            const monthNames = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

            financialContext = {
                balance,
                valeBalance,
                accumulated,
                totalInc,
                totalExp,
                cardBalance,
                cardBreakdown,
                topCategories,
                monthlyGoal: master.monthlyGoal || 0,
                cards: master.cards || [],
                accounts: master.accounts || [],
                currentMonth: monthNames[m] + '/' + y,
                txCount: txs.length
            };
        } catch(e) {
            console.error('AI context error:', e);
            financialContext = {};
        }
    }

    // Render a chat message bubble
    function addMessage(role, text, actionData, shouldSave = true) {
        const wrap = document.createElement('div');
        wrap.className = `ai-msg ai-msg-${role}`;

        if (shouldSave) {
            chatHistory.push({ role: role === 'bot' ? 'assistant' : 'user', content: text });
            saveHistoryToStorage();
        }

        const avatar = document.createElement('div');
        avatar.className = 'ai-msg-avatar';
        avatar.textContent = role === 'bot' ? '✨' : '👤';

        const bubble = document.createElement('div');
        bubble.className = 'ai-msg-bubble';
        // Render **bold** markdown
        bubble.innerHTML = text
            .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.+?)\*/g, '<strong>$1</strong>');

        wrap.appendChild(avatar);
        wrap.appendChild(bubble);

        // Transaction interactive confirmation card
        if (actionData && actionData.type === 'add_transaction') {
            const d = actionData.data;
            const card = document.createElement('div');
            card.className = 'ai-action-card';
            const isInc = d.type === 'income';
            const catList = CATEGORIES[d.type] || CATEGORIES.expense;

            // Build the category <select> options
            const catOptions = catList.map(c =>
                `<option value="${c}" ${c === d.category ? 'selected' : ''}>${c}</option>`
            ).join('');

            // Build the payment method options
            const payOptions = [
                { value: 'dinheiro', label: '💵 Dinheiro' },
                { value: 'vale',     label: '🎫 Vale Alimentação' },
                { value: 'cartao',   label: '💳 Cartão de Crédito' },
                { value: 'conta',    label: '🏦 Conta Bancária' }
            ].map(p =>
                `<option value="${p.value}" ${p.value === (d.payment || 'dinheiro') ? 'selected' : ''}>${p.label}</option>`
            ).join('');

            const amtColor = isInc ? 'var(--accent-green)' : 'var(--accent-red)';
            const amtSign  = isInc ? '+' : '-';
            const typeLabel = isInc ? '💰 Receita' : '💸 Despesa';

            card.innerHTML = `
                <div class="ai-confirm-card">
                    <div class="ai-confirm-header">
                        <span class="ai-confirm-badge ${isInc ? 'income' : 'expense'}">${typeLabel}</span>
                        <span class="ai-confirm-amount" style="color:${amtColor}">${amtSign} ${formatCurrency(d.amount)}</span>
                    </div>
                    <div class="ai-confirm-fields">
                        <label class="ai-confirm-label">✏️ Descrição</label>
                        <input class="ai-confirm-input" id="aic-desc" type="text" value="${d.description}" placeholder="Descrição do lançamento">

                        <label class="ai-confirm-label">📂 Categoria</label>
                        <select class="ai-confirm-select" id="aic-cat">${catOptions}</select>

                        <label class="ai-confirm-label">💳 Forma de Pagamento</label>
                        <select class="ai-confirm-select" id="aic-pay">${payOptions}</select>
                    </div>
                    <div class="ai-confirm-actions">
                        <button class="ai-confirm-btn confirm" id="aic-btn-confirm">✅ Confirmar Lançamento</button>
                        <button class="ai-confirm-btn cancel" id="aic-btn-cancel">❌ Cancelar</button>
                    </div>
                </div>
            `;
            bubble.appendChild(card);

            // Wire up Confirm button
            card.querySelector('#aic-btn-confirm').onclick = async (e) => {
                const btn = e.currentTarget;
                btn.disabled = true;
                btn.textContent = '⏳ Salvando...';

                const desc      = card.querySelector('#aic-desc').value.trim();
                const category  = card.querySelector('#aic-cat').value;
                const payMethod = card.querySelector('#aic-pay').value;

                let finalDescription = desc;
                if (payMethod === 'cartao') {
                    finalDescription += ' [cartão]';
                } else if (payMethod === 'vale') {
                    finalDescription += ' [VA]';
                }

                try {
                    await db.addTransaction({
                        date: d.date,
                        description: finalDescription,
                        amount: Number(d.amount),
                        type: d.type,
                        category: category
                    });

                    // Replace card with success summary
                    const payLabels = { dinheiro: '💵 Dinheiro', vale: '🎫 Vale', cartao: '💳 Cartão', conta: '🏦 Conta' };
                    card.innerHTML = `
                        <div class="ai-confirm-success">
                            <span class="ai-confirm-success-icon">✅</span>
                            <div>
                                <strong style="color:#4ade80;font-size:0.9rem;">Lançamento confirmado!</strong><br>
                                <span style="font-size:0.78rem;color:var(--text-secondary);">
                                    <strong style="color:#e2e8f0;">${desc}</strong> · ${category} · ${payLabels[payMethod] || '💵 Dinheiro'} · 
                                    <strong style="color:${amtColor}">${amtSign} ${formatCurrency(d.amount)}</strong>
                                </span>
                            </div>
                        </div>
                    `;
                    await renderDashboard();
                    if (document.getElementById('view-insights').classList.contains('active')) await renderInsights();
                    if (document.getElementById('view-cartao').classList.contains('active')) await renderCardView();
                } catch(err) {
                    btn.disabled = false;
                    btn.textContent = '✅ Confirmar Lançamento';
                    card.querySelector('.ai-confirm-actions').insertAdjacentHTML('afterend',
                        `<p style="color:var(--accent-red);font-size:0.78rem;margin-top:0.4rem;">❌ Erro: ${err.message}</p>`
                    );
                }
            };

            // Wire up Cancel button
            card.querySelector('#aic-btn-cancel').onclick = () => {
                card.innerHTML = `<p style="font-size:0.8rem;color:var(--text-muted);text-align:center;padding:0.5rem 0;">🚫 Lançamento cancelado.</p>`;
            };
        }

        messagesEl.appendChild(wrap);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        return wrap;
    }

    // Typing indicator
    function addTyping() {
        const wrap = document.createElement('div');
        wrap.className = 'ai-msg ai-msg-bot';
        wrap.id = 'ai-typing';
        wrap.innerHTML = `
            <div class="ai-msg-avatar">✨</div>
            <div class="ai-msg-bubble" style="padding:0.8rem 1rem;">
                <span class="ai-typing-dot"></span>
                <span class="ai-typing-dot"></span>
                <span class="ai-typing-dot"></span>
            </div>`;
        messagesEl.appendChild(wrap);
        messagesEl.scrollTop = messagesEl.scrollHeight;
        return wrap;
    }

    // Open chat modal — always refresh context on open
    const openChat = async () => {
        modal.classList.add('active');
        lucide.createIcons();
        checkExpiration(); // Clean expired chats or load saved chats
        updateStatsBar();
        
        if (statsInterval) clearInterval(statsInterval);
        statsInterval = setInterval(updateStatsBar, 10000); // 10s interval when open

        await loadContext();
        setTimeout(() => inputEl.focus(), 200);
    };

    chatBtn.onclick = openChat;
    const floatChatBtn = document.getElementById('floating-ai-chat-btn');
    if (floatChatBtn) {
        floatChatBtn.onclick = openChat;
    }

    // Fallback inteligente para o chat quando o backend de IA não responder
    function parseLocalFallbackMessage(message, context) {
        const msg = message.toLowerCase().trim();
        const today = new Date().toISOString().split('T')[0];
        const fmt = (v) => formatCurrency(v);

        const normalizeLocalStr = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

        if (/(senha|password|token|chave|login|segurança|credentials|credenciais)/.test(msg)) {
            return {
                reply: `🔒 Por motivos de segurança, eu não posso fornecer, alterar ou discutir informações de senhas, credenciais, tokens ou chaves de segurança do sistema.`
            };
        }

        const amountMatch = msg.match(/(?:r\$\s*)?(\d+(?:[.,]\d{1,2})?)\s*(?:reais?|real)?/i);
        const amount = amountMatch ? parseFloat(amountMatch[1].replace(',', '.')) : null;

        const isExpense = /(gastei|paguei|comprei|despesa|saiu|gasto|compra|lançar|lancar|lança|lanca|pagar|registrar|adicionar|add)/.test(msg);
        const isIncome  = /(recebi|ganhei|entrou|salário|receita|renda|ganho|depositou|caiu|receber|depósito|deposito)/.test(msg);

        const isCard    = /(cartão|cartao|crédito|credito|card|nubank|itau|itaú|bradesco|santander)/.test(msg);
        const isVale    = /(vale|va|alimentação|alimentacao|refeição|refeicao|ticket)/.test(msg);
        const isAccount = /(conta|banco|transferência|pix|inter|bradesco|santander|itau|itaú|nubank)/.test(msg);
        const payment   = isCard ? 'cartao' : (isVale ? 'vale' : (isAccount ? 'conta' : 'dinheiro'));

        const normMsg = normalizeLocalStr(msg);
        let cardName = null;
        if (isCard && context?.cards?.length) {
            const found = context.cards.find(c => normMsg.includes(normalizeLocalStr(c.name)));
            cardName = found ? found.name : context.cards[0].name;
        }

        let accountName = null;
        if (isAccount && context?.accounts?.length) {
            const found = context.accounts.find(a => normMsg.includes(normalizeLocalStr(a)));
            accountName = found || context.accounts[0];
        }

        if ((isExpense || isIncome) && amount && amount > 0) {
            let description = message
                .replace(/(?:r\$\s*)?\d+(?:[.,]\d{1,2})?\s*(?:reais?|real)?/gi, '')
                .replace(/^(gastei|paguei|comprei|recebi|ganhei|entrou|lançar|lancar|lança|lanca|pagar|registrar|adicionar|add|receber)\s*(no|na|em|com|de|pelo|pela|um|uma|a|o)?\s*/i, '')
                .replace(/\s*(no\s+)?(cartão|cartao|crédito|credito|card|nubank|itau|itaú|bradesco|santander|vale|va|ticket)\b/gi, '')
                .trim();
            if (!description || description.length < 2) description = isIncome ? 'Receita' : 'Despesa';
            description = description.charAt(0).toUpperCase() + description.slice(1);

            const category = isIncome ? 'Salário' : (isCard ? 'Cartão de Crédito' : 'Outros');
            const type = isIncome ? 'income' : 'expense';

            let detailLabel = '';
            if (payment === 'cartao' && cardName) detailLabel = ` no cartão **${cardName}**`;
            else if (payment === 'conta' && accountName) detailLabel = ` na conta **${accountName}**`;

            return {
                reply: isIncome
                    ? `💰 Registrar receita de **${fmt(amount)}** — "${description}"${detailLabel}. Confirma?`
                    : `💸 Lançar despesa de **${fmt(amount)}** em "${description}" (${category})${detailLabel}. Confirma?`,
                action: {
                    type: 'add_transaction',
                    data: { description, amount, type, category, payment, cardName, accountName, date: today }
                }
            };
        }

        if (/(saldo|quanto tenho|quanto sobrou|tenho disponível|disponível|dinheiro)/.test(msg) && !isExpense && !isIncome) {
            const acc  = context?.accumulated ?? 0;
            const vale = context?.valeBalance ?? 0;
            const card = context?.cardBalance ?? 0;
            let reply = `💰 **Saldo dinheiro/contas:** ${fmt(acc)}\n🟡 **Vale alimentação:** ${fmt(vale)}`;
            if (card > 0) reply += `\n💳 **Fatura cartão em aberto:** ${fmt(card)}`;
            return { reply };
        }

        if (/(fatura|quanto.*cart|cart.*quanto|devo|divida|dívida)/.test(msg) && !isExpense && !isIncome) {
            const breakdown = context?.cardBreakdown || [];
            if (breakdown.length > 0) {
                const lines = breakdown.map(c => `• ${c.name}: **${fmt(c.owes)}**`).join('\n');
                return { reply: `💳 **Faturas em aberto por cartão:**\n${lines}` };
            }
            const card = context?.cardBalance ?? 0;
            return { reply: `💳 **Total fatura em aberto:** ${fmt(card)}` };
        }

        if (/(resumo|relatório|relatorio|gastos do mês|como estou|como está|situação|quanto gastei)/.test(msg)) {
            const exp    = context?.totalExp ?? 0;
            const inc    = context?.totalInc ?? 0;
            const bal    = inc - exp;
            const period = context?.currentMonth || 'este mês';
            const count  = context?.txCount ?? 0;
            const topCats = (context?.topCategories || []).slice(0, 5);
            const catsText = topCats.map(([c, v]) => `• ${c}: **${fmt(v)}**`).join('\n') || '• Sem dados ainda';
            return {
                reply: `📊 **Resumo de ${period}** (${count} lançamentos):\n\n• Receitas: **${fmt(inc)}**\n• Despesas: **${fmt(exp)}**\n• Saldo: **${fmt(bal)}**\n\n🏆 **Maiores gastos:**\n${catsText}`
            };
        }

        if (/(dica|conselho|como economizar|sugestão|sugestao|ajuda a economizar|poupar)/.test(msg)) {
            const exp = context?.totalExp ?? 0;
            const inc = context?.totalInc ?? 0;
            const bal = inc - exp;
            const topCat = context?.topCategories?.[0]?.[0] ?? 'suas despesas';
            if (bal < 0) return { reply: `🚨 Seu saldo está negativo! Reduza gastos em **${topCat}**, sua maior categoria.` };
            const pct = inc > 0 ? ((bal / inc) * 100).toFixed(0) : 0;
            if (Number(pct) >= 20) return { reply: `✅ Excelente! Você está guardando ${pct}% da renda este mês.` };
            return { reply: `💡 Você está gastando muito em **${topCat}**. Uma boa prática é limitar essa categoria a 30% da renda mensal.` };
        }

        if (/^(oi|olá|ola|bom dia|boa tarde|boa noite|hello|hi|hey)\b/.test(msg)) {
            return {
                reply: `Olá! 👋 Sou seu assistente financeiro. Posso:\n\n💸 **Registrar lançamentos** — "Gastei 50 no mercado"\n📊 **Mostrar relatórios** — "Resumo do mês"\n💰 **Mostrar saldo** — "Qual meu saldo?"\n💳 **Ver fatura** — "Quanto devo no cartão?"\n💡 **Dar dicas** — "Como posso economizar?"`
            };
        }

        return {
            reply: `Posso te ajudar com:\n• "Gastei R$ 80 no mercado"\n• "Recebi salário de R$ 3000"\n• "Qual meu saldo?"\n• "Resumo do mês"\n• "Quanto devo no cartão?"`
        };
    }

    // Send message
    const sendMessage = async () => {
        const text = inputEl.value.trim();
        if (!text) return;

        // Verify minute/hourly message limits
        const canSend = checkRateLimitsAndBlock();
        if (!canSend) return;

        inputEl.value = '';
        inputEl.disabled = true;
        sendBtn.disabled = true;

        addMessage('user', text, null, true); // adds to chatHistory and saves to storage

        const typing = addTyping();

        try {
            await loadContext();
            let data = null;
            try {
                const res = await fetch('/api/chat', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        message: text,
                        history: chatHistory.slice(-10),
                        context: financialContext
                    })
                });
                if (res.ok) {
                    data = await res.json();
                }
            } catch (netErr) {
                console.warn('Endpoint /api/chat falhou, processando com IA local:', netErr);
            }

            if (!data || !data.reply) {
                data = parseLocalFallbackMessage(text, financialContext);
            }

            typing.remove();
            const reply = data.reply || 'Desculpe, não consegui processar. Tente novamente.';
            addMessage('bot', reply, data.action, true); // adds to chatHistory and saves to storage
        } catch(err) {
            console.error('Erro no chat IA:', err);
            typing.remove();
            const fallbackReply = parseLocalFallbackMessage(text, financialContext);
            addMessage('bot', fallbackReply.reply, fallbackReply.action, true);
        } finally {
            inputEl.disabled = false;
            sendBtn.disabled = false;
            inputEl.focus();
        }
    };

    sendBtn.onclick = sendMessage;
    inputEl.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
    });

    // Suggestion chips
    document.querySelectorAll('.ai-chip').forEach(chip => {
        chip.onclick = () => {
            const t = chip.dataset.text;
            inputEl.value = t;
            if (t.endsWith(' ')) {
                inputEl.focus();
                inputEl.setSelectionRange(t.length, t.length);
            } else {
                sendMessage();
            }
        };
    });

    // ============ VOICE INPUT (Web Speech API) ============
    const voiceBtn = document.getElementById('ai-voice-btn');
    const voiceStatusEl = document.getElementById('ai-voice-status');

    function setVoiceStatus(msg, color) {
        if (voiceStatusEl) {
            voiceStatusEl.textContent = msg;
            voiceStatusEl.style.color = color || 'var(--text-secondary)';
            voiceStatusEl.style.display = msg ? 'block' : 'none';
        }
    }

    if (voiceBtn && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
        let isRecording = false;
        let activeRecognition = null;

        voiceBtn.onclick = () => {
            if (isRecording) {
                if (activeRecognition) {
                    try { activeRecognition.stop(); } catch(e) {}
                }
                isRecording = false;
                voiceBtn.classList.remove('recording');
                setVoiceStatus('');
                inputEl.placeholder = 'Ex: Gastei 50 reais no mercado...';
                return;
            }

            // Always create a new recognition instance for reliability
            try {
                const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
                activeRecognition = null;
                const recognition = new SpeechRecognition();
                recognition.lang = 'pt-BR';
                recognition.continuous = false;
                recognition.interimResults = false;
                recognition.maxAlternatives = 3;

                recognition.onstart = () => {
                    isRecording = true;
                    voiceBtn.classList.add('recording');
                    voiceBtn.title = 'Gravando... clique para parar';
                    inputEl.placeholder = '🎙️ Ouvindo...';
                    setVoiceStatus('🎙️ Ouvindo... Fale agora!', '#a78bfa');
                };

                recognition.onresult = (event) => {
                    // Pick the most confident alternative
                    let best = event.results[0][0].transcript;
                    let bestConf = event.results[0][0].confidence;
                    for (let i = 1; i < event.results[0].length; i++) {
                        if (event.results[0][i].confidence > bestConf) {
                            best = event.results[0][i].transcript;
                            bestConf = event.results[0][i].confidence;
                        }
                    }
                    inputEl.value = best;
                    setVoiceStatus('✅ Reconhecido: "' + best + '"', 'var(--accent-green)');
                    inputEl.focus();
                    setTimeout(() => { sendMessage(); setVoiceStatus(''); }, 700);
                };

                recognition.onerror = (event) => {
                    console.warn('Voice recognition error:', event.error);
                    isRecording = false;
                    voiceBtn.classList.remove('recording');
                    voiceBtn.title = 'Usar voz';
                    inputEl.placeholder = 'Ex: Gastei 50 reais no mercado...';
                    activeRecognition = null;

                    if (event.error === 'not-allowed') {
                        setVoiceStatus('❌ Microfone bloqueado. Permita o acesso nas configurações.', 'var(--accent-red)');
                        addMessage('bot', '🎤 **Permissão de microfone negada.**\n\nPara usar voz:\n1. Clique no ícone 🔒 ou 🎤 na barra de endereço do Chrome\n2. Permita o acesso ao Microfone\n3. Recarregue a página e tente novamente.');
                    } else if (event.error === 'network') {
                        setVoiceStatus('❌ Sem internet para reconhecimento de voz.', 'var(--accent-red)');
                        addMessage('bot', '🌐 Erro de rede no reconhecimento de voz. Verifique sua conexão e tente novamente.');
                    } else if (event.error === 'no-speech') {
                        setVoiceStatus('⚠️ Nenhum áudio detectado. Tente novamente.', '#fbbf24');
                    } else if (event.error !== 'aborted') {
                        setVoiceStatus('❌ Erro: ' + event.error, 'var(--accent-red)');
                        addMessage('bot', `🎤 Erro no microfone (${event.error}). Tente novamente ou use o teclado.`);
                    } else {
                        setVoiceStatus('');
                    }
                };

                recognition.onend = () => {
                    isRecording = false;
                    voiceBtn.classList.remove('recording');
                    voiceBtn.title = 'Usar voz';
                    inputEl.placeholder = 'Ex: Gastei 50 reais no mercado...';
                    activeRecognition = null;
                };

                activeRecognition = recognition;
                recognition.start();
            } catch(e) {
                console.error('Falha ao iniciar SpeechRecognition:', e);
                isRecording = false;
                setVoiceStatus('❌ Voz não suportada neste dispositivo/navegador.', 'var(--accent-red)');
                addMessage('bot', '❌ Não foi possível ativar o microfone. Use o Chrome no Android ou desktop para suporte a voz.');
            }
        };
    } else if (voiceBtn) {
        // Show a disabled state instead of hiding
        voiceBtn.style.opacity = '0.4';
        voiceBtn.style.cursor = 'not-allowed';
        voiceBtn.title = 'Reconhecimento de voz não disponível neste navegador';
        voiceBtn.onclick = () => {
            setVoiceStatus('❌ Use o Google Chrome para suporte a voz.', 'var(--accent-red)');
        };
    }
}
