(function () {
  'use strict';

  const state = { root: null, page: 1, pages: 1, lookupToken: 0, clientFound: false, currentDossier: null };

  function byId(id) { return document.getElementById(id); }
  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  }
  function showToast(message, type) {
    if (window.App && App.showToast) App.showToast(message, type);
    else window.alert(message);
  }
  function clientCode(row) { return row && (row.codigo || row.clientCode || row.client_code || row.codigoCliente || row.code); }
  function cleanCode(value) { return String(value || '').replace(/\D/g, '').replace(/^0+/, '') || String(value || '').trim().toLowerCase(); }
  function sameCode(a, b) { return cleanCode(a) === cleanCode(b); }

  function fallbackClient(code) {
    const clients = window.Store && Store.getClients ? Store.getClients() : [];
    return (clients || []).find(row => sameCode(clientCode(row), code)) || null;
  }

  function namesFromRow(row, fallback) {
    const base = row || {};
    const extra = fallback || {};
    return {
      fantasyName: String(base.fantasia || base.nomeFantasia || base.fantasyName || extra.name || extra.fantasia || extra.nomeFantasia || extra.fantasyName || '').trim(),
      legalName: String(base.razaoSocial || base.razao_social || base.legalName || base.companyName || extra.companyName || extra.razaoSocial || extra.razao_social || extra.legalName || '').trim()
    };
  }

  function clearClient() {
    state.clientFound = false;
    byId('client-change-fantasy').value = '';
    byId('client-change-legal').value = '';
    byId('client-change-legal').readOnly = true;
    byId('client-change-confirmed').checked = false;
    byId('client-change-confirmed').disabled = true;
    byId('client-change-legal-help').textContent = '';
  }

  async function lookupClient() {
    const codeInput = byId('client-change-code');
    const code = String(codeInput.value || '').trim();
    const status = byId('client-change-lookup-status');
    if (!code) {
      clearClient();
      status.textContent = 'Informe o código do cliente.';
      codeInput.focus();
      return;
    }
    const token = ++state.lookupToken;
    clearClient();
    status.textContent = 'Buscando cliente...';
    try {
      let row = null;
      if (window.ClientesImportadosOperacoes && ClientesImportadosOperacoes.findImportedClientByCode) {
        row = await ClientesImportadosOperacoes.findImportedClientByCode(code);
      } else if (window.App && App.fetchFromApi) {
        const response = await App.fetchFromApi(`/api/clientes-importados/lookup/${encodeURIComponent(code)}`);
        row = response && response.client;
      }
      if (token !== state.lookupToken) return;
      const registered = fallbackClient(code);
      if (!row && !registered) throw new Error('Código de cliente não encontrado na base cadastrada.');
      const names = namesFromRow(row, registered);
      if (!names.fantasyName) throw new Error('O cliente foi localizado, mas está sem nome fantasia na base.');

      byId('client-change-fantasy').value = names.fantasyName;
      byId('client-change-legal').value = names.legalName;
      byId('client-change-legal').readOnly = !!names.legalName;
      byId('client-change-confirmed').disabled = false;
      state.clientFound = true;
      status.textContent = 'Cliente localizado. Confira os dados antes de confirmar.';
      if (!names.legalName) {
        byId('client-change-legal-help').textContent = 'A razão social não veio na base atual. Preencha-a para confirmar este cliente.';
        byId('client-change-legal').focus();
      } else {
        byId('client-change-legal-help').textContent = 'Razão social localizada na base cadastrada.';
      }
      window.FormDrafts && FormDrafts.save && FormDrafts.save(byId('client-change-form'));
    } catch (err) {
      if (token !== state.lookupToken) return;
      clearClient();
      status.textContent = err.message || 'Cliente não encontrado.';
    }
  }

  function setDynamic(checkboxId, wrapperId, fieldId) {
    const checkbox = byId(checkboxId);
    const wrapper = byId(wrapperId);
    const field = byId(fieldId);
    const visible = !!checkbox.checked;
    wrapper.classList.toggle('visible', visible);
    if (field) field.required = visible;
  }

  function updateDynamicFields() {
    setDynamic('client-change-type-address', 'client-change-address-wrap', 'client-change-new-address');
    setDynamic('client-change-type-cnpj', 'client-change-cnpj-wrap', 'client-change-new-cnpj');
    setDynamic('client-change-type-legal', 'client-change-new-legal-wrap', 'client-change-new-legal');
    setDynamic('client-change-type-other', 'client-change-other-wrap', 'client-change-other-description');
    const payment = document.querySelector('input[name="client-change-payment"]:checked');
    const needsPayment = payment && payment.value === 'no';
    byId('client-change-payment-wrap').classList.toggle('visible', !!needsPayment);
    byId('client-change-new-payment').required = !!needsPayment;
  }

  function populateUnits() {
    const select = byId('client-change-unit');
    const user = Store.getLoggedUser ? Store.getLoggedUser() : {};
    const allUnits = Store.getUnits ? Store.getUnits() : [];
    const permitted = Array.isArray(user.unitIds) && user.unitIds.length ? user.unitIds.map(String) : [String(user.unitId || '')];
    const canSeeAll = user.allUnits === true || permitted.includes('all') || String(user.profile || '').toLowerCase().includes('administrador');
    const units = canSeeAll ? allUnits : allUnits.filter(unit => permitted.includes(String(unit.id)));
    select.innerHTML = '<option value="">Selecione...</option>' + units.map(unit => `<option value="${escapeHtml(unit.id)}">${escapeHtml(unit.name)}</option>`).join('');
    const active = Store.getActiveUnitId ? Store.getActiveUnitId() : '';
    if (active && active !== 'all' && units.some(unit => String(unit.id) === String(active))) select.value = active;
    else if (units.length === 1) select.value = units[0].id;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString('pt-BR', { dateStyle:'short', timeStyle:'short' });
  }

  function changesLabel(item) {
    const labels = [];
    if (item.changeAddress) labels.push('Endereço');
    if (item.changeCnpj) labels.push('CNPJ');
    if (item.changeLegalName) labels.push('Razão Social');
    if (item.changeOther) labels.push('Outros');
    return labels.join(', ') || '-';
  }

  function statusClass(status) {
    return String(status || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  async function openAttachment(url) {
    const target = String(url || '').trim();
    if (!target) return;
    if (/^https:\/\//i.test(target) && !target.startsWith(window.location.origin)) {
      window.open(target, '_blank', 'noopener');
      return;
    }
    try {
      const token = Store.getToken ? Store.getToken() : '';
      const apiBase = App.getApiBaseUrl ? App.getApiBaseUrl() : '';
      const response = await fetch(`${apiBase}${target}`, { headers: token ? { Authorization:`Bearer ${token}` } : {} });
      if (!response.ok) throw new Error('Não foi possível abrir o anexo.');
      const blobUrl = URL.createObjectURL(await response.blob());
      window.open(blobUrl, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      showToast(err.message || 'Não foi possível abrir o anexo.', 'error');
    }
  }

  function closeDossier() {
    const modal = byId('client-change-dossier-modal');
    if (modal) modal.classList.remove('open');
    state.currentDossier = null;
  }

  function changeBlock(label, value) {
    return `<div class="client-change-dossier-change"><small>${escapeHtml(label)}</small><strong>${escapeHtml(value || '-')}</strong></div>`;
  }

  function renderDossier(item) {
    state.currentDossier = item;
    const subtitle = byId('client-change-dossier-subtitle');
    const content = byId('client-change-dossier-content');
    const actions = byId('client-change-dossier-actions');
    subtitle.textContent = `${item.id} • ${item.fantasyName || '-'} • Status: ${item.status || 'Pendente'}`;

    const changes = [];
    if (item.changeAddress) changes.push(changeBlock('Novo endereço', item.newAddress));
    if (item.changeCnpj) changes.push(changeBlock('Novo CNPJ', item.newCnpj));
    if (item.changeLegalName) changes.push(changeBlock('Nova razão social', item.newLegalName));
    if (item.changeOther) changes.push(changeBlock('Outra alteração', item.otherDescription));
    if (!item.keepCurrentPaymentTerms) changes.push(changeBlock('Nova forma de pagamento', item.newPaymentTerms));

    const attachment = item.changeCnpj
      ? `<div class="client-change-dossier-card"><h4>Documento do CNPJ</h4><div class="client-change-dossier-fields"><div class="client-change-dossier-field wide"><small>Foto ou PDF enviado</small>${item.cnpjAttachmentUrl ? `<strong>${escapeHtml(item.cnpjAttachmentName || 'Documento anexado')}</strong><button class="btn btn-secondary" id="client-change-dossier-attachment" type="button" style="margin-top:9px;">Abrir foto/PDF do CNPJ</button>` : '<strong>Nenhum arquivo foi anexado nesta solicitação.</strong>'}</div></div></div>`
      : '';
    const review = String(item.status) !== 'Pendente'
      ? `<div class="client-change-dossier-card"><h4>Avaliação</h4><div class="client-change-dossier-fields"><div class="client-change-dossier-field"><small>Resultado</small><strong><span class="client-change-badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span></strong></div><div class="client-change-dossier-field"><small>Avaliado por</small><strong>${escapeHtml(item.reviewerName || '-')}</strong></div><div class="client-change-dossier-field wide"><small>Data e hora da avaliação</small><strong>${escapeHtml(formatDate(item.reviewedAt))}</strong></div></div></div>`
      : '';

    content.innerHTML = `
      <div class="client-change-dossier-card">
        <h4>Identificação da Solicitação</h4>
        <div class="client-change-dossier-fields">
          <div class="client-change-dossier-field"><small>Código do cliente</small><strong>${escapeHtml(item.clientCode)}</strong></div>
          <div class="client-change-dossier-field"><small>Nome fantasia</small><strong>${escapeHtml(item.fantasyName)}</strong></div>
          <div class="client-change-dossier-field wide"><small>Razão social atual</small><strong>${escapeHtml(item.legalName)}</strong></div>
          <div class="client-change-dossier-field"><small>Solicitante</small><strong>${escapeHtml(item.sellerName)}</strong></div>
          <div class="client-change-dossier-field"><small>Data do lançamento</small><strong>${escapeHtml(formatDate(item.created_at))}</strong></div>
          <div class="client-change-dossier-field"><small>Unidade</small><strong>${escapeHtml(item.unitId)}</strong></div>
          <div class="client-change-dossier-field"><small>Status</small><strong><span class="client-change-badge ${statusClass(item.status)}">${escapeHtml(item.status || 'Pendente')}</span></strong></div>
        </div>
      </div>
      <div class="client-change-dossier-card">
        <h4>Informações que devem ser alteradas</h4>
        <div style="display:grid;gap:10px;padding:13px;">${changes.join('') || '<span style="color:var(--text-muted);">Nenhuma alteração informada.</span>'}</div>
      </div>
      <div class="client-change-dossier-card">
        <h4>Formas de Pagamento</h4>
        <div class="client-change-dossier-fields"><div class="client-change-dossier-field wide"><small>Decisão do vendedor</small><strong>${item.keepCurrentPaymentTerms ? 'Manter as formas de pagamento atuais' : escapeHtml(item.newPaymentTerms || 'Nova forma informada')}</strong></div></div>
      </div>
      ${attachment}
      ${review}`;

    actions.innerHTML = `
      ${item.canDelete ? '<button id="client-change-dossier-delete" class="btn client-change-danger" type="button">Apagar solicitação</button>' : ''}
      ${item.canReview ? '<button id="client-change-dossier-reject" class="btn client-change-danger" type="button">Reprovar</button><button id="client-change-dossier-approve" class="btn client-change-success" type="button">Confirmar alteração feita</button>' : ''}
      <button id="client-change-dossier-close" class="btn btn-secondary" type="button">Fechar</button>`;
    byId('client-change-dossier-close').addEventListener('click', closeDossier);
    if (byId('client-change-dossier-attachment')) byId('client-change-dossier-attachment').addEventListener('click', () => openAttachment(item.cnpjAttachmentUrl));
    if (byId('client-change-dossier-delete')) byId('client-change-dossier-delete').addEventListener('click', deleteCurrentRequest);
    if (byId('client-change-dossier-reject')) byId('client-change-dossier-reject').addEventListener('click', () => reviewCurrentRequest('Reprovado'));
    if (byId('client-change-dossier-approve')) byId('client-change-dossier-approve').addEventListener('click', () => reviewCurrentRequest('Aprovado'));
  }

  async function openDossier(id) {
    const modal = byId('client-change-dossier-modal');
    modal.classList.add('open');
    byId('client-change-dossier-subtitle').textContent = 'Carregando informações...';
    byId('client-change-dossier-content').innerHTML = '<div style="padding:24px;text-align:center;color:var(--text-muted);">Carregando dossiê...</div>';
    byId('client-change-dossier-actions').innerHTML = '<button id="client-change-dossier-close" class="btn btn-secondary" type="button">Fechar</button>';
    byId('client-change-dossier-close').addEventListener('click', closeDossier);
    try {
      const response = await App.fetchFromApi(`/api/client-change-requests/${encodeURIComponent(id)}`);
      renderDossier(response.request);
    } catch (err) {
      byId('client-change-dossier-content').innerHTML = `<div style="padding:24px;color:var(--danger);">${escapeHtml(err.message || 'Não foi possível abrir o dossiê.')}</div>`;
    }
  }

  async function reviewCurrentRequest(status) {
    const item = state.currentDossier;
    if (!item || !item.canReview) return;
    const question = status === 'Aprovado'
      ? 'Confirma que a alteração cadastral foi realizada e pode ser aprovada?'
      : 'Confirma a reprovação desta solicitação?';
    if (!window.confirm(question)) return;
    try {
      const response = await App.fetchFromApi(`/api/client-change-requests/${encodeURIComponent(item.id)}/status`, {
        method:'PATCH',
        body:JSON.stringify({ status })
      });
      showToast(status === 'Aprovado' ? 'Alteração marcada como aprovada.' : 'Solicitação reprovada.');
      renderDossier(response.request);
      await loadRequests(state.page);
    } catch (err) {
      showToast(err.message || 'Não foi possível avaliar a solicitação.', 'error');
    }
  }

  async function deleteCurrentRequest() {
    const item = state.currentDossier;
    if (!item || !item.canDelete) return;
    if (!window.confirm('Deseja apagar esta solicitação pendente? Esta ação removerá o item da lista.')) return;
    try {
      await App.fetchFromApi(`/api/client-change-requests/${encodeURIComponent(item.id)}`, { method:'DELETE' });
      showToast('Solicitação pendente apagada.');
      closeDossier();
      await loadRequests(state.page);
    } catch (err) {
      showToast(err.message || 'Não foi possível apagar a solicitação.', 'error');
    }
  }

  async function loadRequests(page) {
    const tbody = byId('client-change-list');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td colspan="7">Carregando solicitações...</td></tr>';
    try {
      const response = await App.fetchFromApi(`/api/client-change-requests?page=${page || 1}&limit=10`);
      const items = Array.isArray(response && response.items) ? response.items : [];
      state.page = response && response.pagination ? response.pagination.page : 1;
      state.pages = response && response.pagination ? response.pagination.pages : 1;
      tbody.innerHTML = items.map(item => `
        <tr class="client-change-row" data-client-change-id="${escapeHtml(item.id)}" title="Clique para abrir o dossiê">
          <td data-label="Data">${escapeHtml(formatDate(item.created_at))}</td>
          <td data-label="Código">${escapeHtml(item.clientCode)}</td>
          <td data-label="Cliente"><strong>${escapeHtml(item.fantasyName)}</strong><br><span style="color:var(--text-muted)">${escapeHtml(item.legalName)}</span></td>
          <td data-label="Alterações">${escapeHtml(changesLabel(item))}${item.cnpjAttachmentUrl ? `<br><button class="btn btn-secondary" type="button" data-client-change-attachment="${escapeHtml(item.cnpjAttachmentUrl)}" style="margin-top:5px;padding:4px 7px;font-size:.67rem;">Abrir anexo</button>` : ''}</td>
          <td data-label="Pagamento">${item.keepCurrentPaymentTerms ? 'Manter atuais' : escapeHtml(item.newPaymentTerms || 'Nova forma informada')}</td>
          <td data-label="Solicitante">${escapeHtml(item.sellerName)}</td>
          <td data-label="Status"><span class="client-change-badge ${statusClass(item.status)}">${escapeHtml(item.status || 'Pendente')}</span><br><small style="color:var(--text-muted);">Clique para ver o dossiê</small></td>
        </tr>`).join('') || '<tr><td colspan="7">Nenhuma solicitação cadastrada.</td></tr>';
      byId('client-change-page').textContent = `Página ${state.page} de ${state.pages}`;
      byId('client-change-prev').disabled = state.page <= 1;
      byId('client-change-next').disabled = state.page >= state.pages;
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="7">${escapeHtml(err.message || 'Não foi possível carregar as solicitações.')}</td></tr>`;
    }
  }

  async function uploadOptionalAttachment() {
    const input = byId('client-change-cnpj-file');
    const file = input.files && input.files[0];
    if (!file) {
      const restoredMeta = String(input.dataset.uploadId || '').split('::');
      return {
        url: input.dataset.uploadedUrl || '',
        name: input.dataset.uploadedName || decodeURIComponent(restoredMeta[0] || ''),
        mime: input.dataset.uploadedMime || restoredMeta[1] || ''
      };
    }
    const extension = String(file.name || '').split('.').pop().toLowerCase();
    const inferredMime = file.type || (extension === 'pdf' ? 'application/pdf' : (['jpg','jpeg','png','gif','webp','heic','heif'].includes(extension) ? `image/${extension === 'jpg' ? 'jpeg' : extension}` : ''));
    if (!(inferredMime === 'application/pdf' || inferredMime.startsWith('image/'))) throw new Error('O anexo do CNPJ deve ser uma imagem ou arquivo PDF.');
    if (file.size > 5 * 1024 * 1024) throw new Error('O anexo do CNPJ deve ter no máximo 5 MB.');
    if (input.dataset.uploadedUrl && input.dataset.uploadedName === file.name) {
      return { url: input.dataset.uploadedUrl, name: file.name, mime: inferredMime };
    }
    const base64 = await Store.fileToBase64(file);
    const url = await App.uploadBase64ToDatabase(base64, file.name, 'alteracao-clientes');
    input.dataset.uploadedUrl = url;
    input.dataset.uploadedName = file.name;
    input.dataset.uploadedMime = inferredMime;
    input.dataset.uploadId = `${encodeURIComponent(file.name)}::${inferredMime}`;
    window.FormDrafts && FormDrafts.save && FormDrafts.save(byId('client-change-form'));
    return { url, name: file.name, mime: inferredMime };
  }

  async function submitForm(event) {
    event.preventDefault();
    const form = event.currentTarget;
    updateDynamicFields();
    if (!state.clientFound) {
      showToast('Busque e confirme o cliente antes de enviar.', 'error');
      return;
    }
    if (!form.reportValidity()) return;
    const selectedChanges = ['address','cnpj','legal','other'].some(type => byId(`client-change-type-${type}`).checked);
    if (!selectedChanges) {
      showToast('Selecione pelo menos uma informação que será alterada.', 'error');
      return;
    }

    const button = byId('client-change-submit');
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Enviando...';
    try {
      const attachment = byId('client-change-type-cnpj').checked ? await uploadOptionalAttachment() : { url:'', name:'', mime:'' };
      const payment = document.querySelector('input[name="client-change-payment"]:checked');
      const payload = {
        unitId: byId('client-change-unit').value,
        clientCode: byId('client-change-code').value.trim(),
        fantasyName: byId('client-change-fantasy').value.trim(),
        legalName: byId('client-change-legal').value.trim(),
        clientConfirmed: byId('client-change-confirmed').checked,
        changeAddress: byId('client-change-type-address').checked,
        changeCnpj: byId('client-change-type-cnpj').checked,
        changeLegalName: byId('client-change-type-legal').checked,
        changeOther: byId('client-change-type-other').checked,
        newAddress: byId('client-change-new-address').value.trim(),
        newCnpj: byId('client-change-new-cnpj').value.trim(),
        newLegalName: byId('client-change-new-legal').value.trim(),
        otherDescription: byId('client-change-other-description').value.trim(),
        keepCurrentPaymentTerms: payment.value === 'yes',
        newPaymentTerms: byId('client-change-new-payment').value.trim(),
        cnpjAttachmentUrl: attachment.url,
        cnpjAttachmentName: attachment.name,
        cnpjAttachmentMime: attachment.mime
      };
      await App.fetchFromApi('/api/client-change-requests', { method:'POST', body:JSON.stringify(payload) });
      showToast('Solicitação de alteração cadastrada com sucesso.');
      form.reset();
      delete byId('client-change-cnpj-file').dataset.uploadedUrl;
      delete byId('client-change-cnpj-file').dataset.uploadedName;
      delete byId('client-change-cnpj-file').dataset.uploadedMime;
      delete byId('client-change-cnpj-file').dataset.uploadId;
      clearClient();
      populateUnits();
      updateDynamicFields();
      await loadRequests(1);
    } catch (err) {
      showToast(err.message || 'Não foi possível enviar a solicitação.', 'error');
      window.FormDrafts && FormDrafts.save && FormDrafts.save(form);
    } finally {
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  function bind(root) {
    if (!root || root.dataset.clientChangeBound === '1') return;
    root.dataset.clientChangeBound = '1';
    state.root = root;
    const form = byId('client-change-form');
    form.addEventListener('submit', submitForm);
    byId('client-change-search').addEventListener('click', lookupClient);
    byId('client-change-code').addEventListener('change', lookupClient);
    byId('client-change-code').addEventListener('input', () => {
      ++state.lookupToken;
      clearClient();
      byId('client-change-lookup-status').textContent = 'Clique em Buscar para consultar este código.';
    });
    ['address','cnpj','legal','other'].forEach(type => byId(`client-change-type-${type}`).addEventListener('change', updateDynamicFields));
    document.querySelectorAll('input[name="client-change-payment"]').forEach(input => input.addEventListener('change', updateDynamicFields));
    byId('client-change-cnpj-file').addEventListener('change', event => {
      delete event.currentTarget.dataset.uploadedUrl;
      delete event.currentTarget.dataset.uploadedName;
      delete event.currentTarget.dataset.uploadedMime;
      delete event.currentTarget.dataset.uploadId;
    });
    byId('client-change-prev').addEventListener('click', () => loadRequests(Math.max(1, state.page - 1)));
    byId('client-change-next').addEventListener('click', () => loadRequests(Math.min(state.pages, state.page + 1)));
    byId('client-change-list').addEventListener('click', event => {
      const button = event.target.closest('[data-client-change-attachment]');
      if (button) {
        openAttachment(button.dataset.clientChangeAttachment);
        return;
      }
      const row = event.target.closest('[data-client-change-id]');
      if (row) openDossier(row.dataset.clientChangeId);
    });
    byId('client-change-dossier-x').addEventListener('click', closeDossier);
    byId('client-change-dossier-close').addEventListener('click', closeDossier);
    byId('client-change-dossier-modal').addEventListener('click', event => {
      if (event.target === event.currentTarget) closeDossier();
    });
    populateUnits();
    updateDynamicFields();
    loadRequests(1);
    setTimeout(() => {
      if (byId('client-change-code').value.trim()) lookupClient();
      updateDynamicFields();
    }, 350);
  }

  function init() { bind(document.getElementById('view-alteracao-clientes')); }

  if (window.Store && Store.getUserAllowedRoutes && !Store.__clientChangeRoutesPatched) {
    const originalRoutes = Store.getUserAllowedRoutes.bind(Store);
    Store.getUserAllowedRoutes = function (user) {
      const routes = Array.from(new Set(originalRoutes(user) || []));
      if (user && routes.includes('#clientes') && !routes.includes('#alteracao-clientes')) routes.push('#alteracao-clientes');
      return routes;
    };
    Store.__clientChangeRoutesPatched = true;
  }

  if (window.UI && UI.applyPermissions && !UI.__clientChangePermissionsPatched) {
    const originalPermissions = UI.applyPermissions.bind(UI);
    UI.applyPermissions = function () {
      const result = originalPermissions();
      const user = Store.getLoggedUser ? Store.getLoggedUser() : null;
      const allowed = user ? Store.getUserAllowedRoutes(user) : [];
      const link = byId('menu-alteracao-clientes');
      if (link) link.style.display = allowed.includes('#alteracao-clientes') ? 'flex' : 'none';
      return result;
    };
    UI.__clientChangePermissionsPatched = true;
  }

  if (window.App && App.loadPageContent && !App.__clientChangePagePatched) {
    const originalLoad = App.loadPageContent.bind(App);
    App.loadPageContent = async function (pageName) {
      const result = await originalLoad(pageName);
      if (pageName === 'alteracao-clientes') init();
      return result;
    };
    const originalRouteChanged = App.onRouteChanged.bind(App);
    App.onRouteChanged = function (hash) {
      const result = originalRouteChanged(hash);
      if (hash === '#alteracao-clientes') {
        const title = byId('header-page-title');
        if (title) title.textContent = 'Alteração de Cadastro de Clientes';
        init();
      }
      return result;
    };
    App.__clientChangePagePatched = true;
  }

  window.ClientChangeRequests = { init, lookupClient, loadRequests, openAttachment, openDossier };
})();
