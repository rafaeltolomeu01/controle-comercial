const crypto = require('crypto');

function text(value, maxLength = 5000) {
  return String(value == null ? '' : value).trim().slice(0, maxLength);
}

function normalize(value) {
  return text(value, 500)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function sameClientCode(left, right) {
  const a = normalize(left);
  const b = normalize(right);
  if (a && b && a === b) return true;
  const aDigits = text(left).replace(/\D/g, '');
  const bDigits = text(right).replace(/\D/g, '');
  return aDigits && bDigits && String(Number(aDigits)) === String(Number(bDigits));
}

function rowCode(row) {
  return row && (row.codigo || row.clientCode || row.client_code || row.codigoCliente || row.code);
}

function findByCode(rows, code) {
  return (Array.isArray(rows) ? rows : []).find(row => sameClientCode(rowCode(row), code)) || null;
}

function booleanValue(value) {
  return value === true || value === 1 || value === '1' || String(value).toLowerCase() === 'true';
}

function safeAttachmentUrl(value) {
  const url = text(value, 4000);
  if (!url) return '';
  if (/^https:\/\//i.test(url) || /^\/api\/uploads\//i.test(url) || /^\/uploads\//i.test(url)) return url;
  return '';
}

function canReviewClientChange(user, isAdminUser) {
  if (isAdminUser(user)) return true;
  const role = normalize(user && user.profile);
  return [
    'responsavelequipamentos',
    'responsavelporequipamentos',
    'responsaveldeequipamentos',
    'responsavelpatrimonio',
    'responsavelpelopatrimonio',
    'gestorequipamentos'
  ].includes(role);
}

module.exports = function registerClientChangeRequests({
  app,
  db,
  isAdminUser,
  getPermittedSellerIds,
  getUserUnitAccess,
  requireAllowedUnit,
  getMergedGlobalStoreValue,
  registrarAuditoriaSistema
}) {
  async function resolveClient(companyId, code) {
    const [importedRows, registeredRows] = await Promise.all([
      getMergedGlobalStoreValue(companyId, 'clientes_importador_sistema'),
      getMergedGlobalStoreValue(companyId, 'clients')
    ]);
    const imported = findByCode(importedRows, code);
    const registered = findByCode(registeredRows, code);
    const source = imported || registered;
    if (!source) return null;

    return {
      code: text(rowCode(source) || code, 120),
      fantasyName: text(
        (imported && (imported.fantasia || imported.nomeFantasia || imported.fantasyName)) ||
        (registered && (registered.name || registered.fantasia || registered.nomeFantasia || registered.fantasyName)),
        255
      ),
      legalName: text(
        (imported && (imported.razaoSocial || imported.razao_social || imported.legalName || imported.companyName)) ||
        (registered && (registered.companyName || registered.razaoSocial || registered.razao_social || registered.legalName)),
        255
      )
    };
  }

  async function permittedRequest(req, id) {
    const companyId = String(req.user.empresa_id || '001');
    const request = await db('client_change_requests')
      .where({ id: String(id), empresa_id: companyId })
      .whereNull('deletedAt')
      .first();
    if (!request) return null;
    if (isAdminUser(req.user)) return request;
    if (canReviewClientChange(req.user, isAdminUser)) {
      const access = await getUserUnitAccess(req.user, db);
      return access.allowAll || access.ids.map(String).includes(String(request.unitId)) ? request : null;
    }
    const allowedUserIds = (await getPermittedSellerIds(req.user, db)).map(String);
    return allowedUserIds.includes(String(request.userId)) ? request : null;
  }

  function responseCapabilities(request, user) {
    return {
      canReview: canReviewClientChange(user, isAdminUser) && String(request.status) === 'Pendente',
      canDelete: String(request.userId) === String(user.id) && String(request.status) === 'Pendente'
    };
  }

  app.get('/api/client-change-requests', async (req, res) => {
    try {
      const companyId = String(req.user.empresa_id || '001');
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
      let scoped = db('client_change_requests').where({ empresa_id: companyId }).whereNull('deletedAt');
      if (!isAdminUser(req.user) && canReviewClientChange(req.user, isAdminUser)) {
        const access = await getUserUnitAccess(req.user, db);
        if (!access.allowAll) scoped = scoped.whereIn('unitId', access.ids.map(String));
      } else if (!isAdminUser(req.user)) {
        const allowedUserIds = (await getPermittedSellerIds(req.user, db)).map(String);
        scoped = scoped.whereIn('userId', allowedUserIds);
      }

      const countRow = await scoped.clone().count({ total: '*' }).first();
      const items = await scoped.clone()
        .orderBy('created_at', 'desc')
        .limit(limit)
        .offset((page - 1) * limit);

      return res.json({
        items: items.map(item => ({ ...item, ...responseCapabilities(item, req.user) })),
        canReview: canReviewClientChange(req.user, isAdminUser),
        pagination: {
          page,
          limit,
          total: Number(countRow && countRow.total) || 0,
          pages: Math.max(1, Math.ceil((Number(countRow && countRow.total) || 0) / limit))
        }
      });
    } catch (err) {
      console.error('Erro ao listar solicitações de alteração cadastral:', err);
      return res.status(500).json({ error: 'Erro ao carregar solicitações de alteração cadastral.' });
    }
  });

  app.get('/api/client-change-requests/:id', async (req, res) => {
    try {
      const request = await permittedRequest(req, req.params.id);
      if (!request) return res.status(404).json({ error: 'Solicitação não encontrada ou sem acesso.' });
      return res.json({ request: { ...request, ...responseCapabilities(request, req.user) } });
    } catch (err) {
      console.error('Erro ao abrir dossiê da alteração cadastral:', err);
      return res.status(500).json({ error: 'Erro ao abrir o dossiê da alteração cadastral.' });
    }
  });

  app.post('/api/client-change-requests', async (req, res) => {
    try {
      const body = req.body || {};
      const companyId = String(req.user.empresa_id || '001');
      const clientCode = text(body.clientCode, 120);
      if (!clientCode) return res.status(400).json({ error: 'Informe o código do cliente.' });
      if (!booleanValue(body.clientConfirmed)) {
        return res.status(400).json({ error: 'Confirme que o cliente localizado está correto.' });
      }

      const client = await resolveClient(companyId, clientCode);
      if (!client) return res.status(404).json({ error: 'Código de cliente não encontrado na base cadastrada.' });

      const fantasyName = client.fantasyName || text(body.fantasyName, 255);
      const legalName = client.legalName || text(body.legalName, 255);
      if (!fantasyName || !legalName) {
        return res.status(400).json({ error: 'Confirme o nome fantasia e a razão social do cliente.' });
      }

      const changeAddress = booleanValue(body.changeAddress);
      const changeCnpj = booleanValue(body.changeCnpj);
      const changeLegalName = booleanValue(body.changeLegalName);
      const changeOther = booleanValue(body.changeOther);
      if (![changeAddress, changeCnpj, changeLegalName, changeOther].some(Boolean)) {
        return res.status(400).json({ error: 'Selecione pelo menos uma informação que será alterada.' });
      }

      const newAddress = text(body.newAddress);
      const newCnpj = text(body.newCnpj, 32);
      const newLegalName = text(body.newLegalName, 255);
      const otherDescription = text(body.otherDescription);
      if (changeAddress && !newAddress) return res.status(400).json({ error: 'Informe o novo endereço.' });
      if (changeCnpj && newCnpj.replace(/\D/g, '').length !== 14) {
        return res.status(400).json({ error: 'Informe o novo CNPJ com 14 números.' });
      }
      if (changeLegalName && !newLegalName) return res.status(400).json({ error: 'Informe a nova razão social.' });
      if (changeOther && !otherDescription) return res.status(400).json({ error: 'Descreva a outra alteração solicitada.' });

      if (typeof body.keepCurrentPaymentTerms !== 'boolean') {
        return res.status(400).json({ error: 'Informe se as formas de pagamento atuais serão mantidas.' });
      }
      const keepCurrentPaymentTerms = body.keepCurrentPaymentTerms;
      const newPaymentTerms = text(body.newPaymentTerms);
      if (!keepCurrentPaymentTerms && !newPaymentTerms) {
        return res.status(400).json({ error: 'Informe a nova forma de pagamento.' });
      }

      const cnpjAttachmentUrl = safeAttachmentUrl(body.cnpjAttachmentUrl);
      const cnpjAttachmentMime = text(body.cnpjAttachmentMime, 150).toLowerCase();
      if (body.cnpjAttachmentUrl && !cnpjAttachmentUrl) {
        return res.status(400).json({ error: 'O endereço do anexo de CNPJ é inválido.' });
      }
      if (cnpjAttachmentUrl && !(cnpjAttachmentMime === 'application/pdf' || cnpjAttachmentMime.startsWith('image/'))) {
        return res.status(400).json({ error: 'O anexo de CNPJ deve ser uma imagem ou arquivo PDF.' });
      }
      if (!changeCnpj && cnpjAttachmentUrl) {
        return res.status(400).json({ error: 'O anexo de CNPJ só pode ser enviado quando a alteração de CNPJ estiver selecionada.' });
      }

      const unitId = await requireAllowedUnit(req.user, body.unitId, { required: true });
      const now = new Date().toISOString();
      const id = `ALT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const record = {
        id,
        empresa_id: companyId,
        unitId,
        userId: String(req.user.id),
        sellerName: text(req.user.name || req.user.username || req.user.id, 255),
        clientCode: client.code || clientCode,
        fantasyName,
        legalName,
        changeAddress,
        changeCnpj,
        changeLegalName,
        changeOther,
        newAddress: changeAddress ? newAddress : null,
        newCnpj: changeCnpj ? newCnpj : null,
        newLegalName: changeLegalName ? newLegalName : null,
        otherDescription: changeOther ? otherDescription : null,
        keepCurrentPaymentTerms,
        newPaymentTerms: keepCurrentPaymentTerms ? null : newPaymentTerms,
        cnpjAttachmentUrl: cnpjAttachmentUrl || null,
        cnpjAttachmentName: cnpjAttachmentUrl ? text(body.cnpjAttachmentName, 255) : null,
        cnpjAttachmentMime: cnpjAttachmentUrl ? cnpjAttachmentMime : null,
        status: 'Pendente',
        created_at: now,
        updated_at: now
      };

      await db('client_change_requests').insert(record);
      await registrarAuditoriaSistema(req, {
        acao: 'SOLICITOU_ALTERACAO_CADASTRAL_CLIENTE',
        modulo: 'Alteração de Cadastro de Clientes',
        registro_id: id,
        detalhes: `${record.sellerName} solicitou alteração cadastral do cliente ${record.clientCode} - ${record.fantasyName}.`,
        dados_depois: record
      });
      return res.status(201).json({ success: true, request: record });
    } catch (err) {
      console.error('Erro ao registrar solicitação de alteração cadastral:', err);
      const status = Number(err.status) || 500;
      return res.status(status).json({ error: status === 500 ? 'Erro ao registrar solicitação de alteração cadastral.' : err.message });
    }
  });

  app.patch('/api/client-change-requests/:id/status', async (req, res) => {
    try {
      if (!canReviewClientChange(req.user, isAdminUser)) {
        return res.status(403).json({ error: 'Somente o responsável pelo patrimônio ou administrador pode avaliar esta solicitação.' });
      }
      const request = await permittedRequest(req, req.params.id);
      if (!request) return res.status(404).json({ error: 'Solicitação não encontrada ou sem acesso.' });
      if (String(request.status) !== 'Pendente') {
        return res.status(409).json({ error: 'Esta solicitação já foi avaliada e não pode ser alterada novamente.' });
      }
      const status = text(req.body && req.body.status, 30);
      if (!['Aprovado', 'Reprovado'].includes(status)) {
        return res.status(400).json({ error: 'Informe se a solicitação foi aprovada ou reprovada.' });
      }

      const now = new Date().toISOString();
      const reviewerName = text(req.user.name || req.user.username || req.user.id, 255);
      const updated = await db('client_change_requests')
        .where({ id: request.id, empresa_id: request.empresa_id, status: 'Pendente' })
        .whereNull('deletedAt')
        .update({
          status,
          reviewedBy: String(req.user.id),
          reviewerName,
          reviewedAt: now,
          updated_at: now
        });
      if (!updated) return res.status(409).json({ error: 'Esta solicitação já foi avaliada por outro usuário.' });

      const after = { ...request, status, reviewedBy: String(req.user.id), reviewerName, reviewedAt: now, updated_at: now };
      await registrarAuditoriaSistema(req, {
        acao: status === 'Aprovado' ? 'APROVOU_ALTERACAO_CADASTRAL_CLIENTE' : 'REPROVOU_ALTERACAO_CADASTRAL_CLIENTE',
        modulo: 'Alteração de Cadastro de Clientes',
        registro_id: request.id,
        detalhes: `${reviewerName} marcou a solicitação ${request.id} como ${status}.`,
        dados_antes: request,
        dados_depois: after
      });
      return res.json({ success: true, request: { ...after, ...responseCapabilities(after, req.user) } });
    } catch (err) {
      console.error('Erro ao avaliar alteração cadastral:', err);
      return res.status(500).json({ error: 'Erro ao avaliar a solicitação de alteração cadastral.' });
    }
  });

  app.delete('/api/client-change-requests/:id', async (req, res) => {
    try {
      const companyId = String(req.user.empresa_id || '001');
      const request = await db('client_change_requests')
        .where({ id: String(req.params.id), empresa_id: companyId })
        .whereNull('deletedAt')
        .first();
      if (!request) return res.status(404).json({ error: 'Solicitação não encontrada.' });
      if (String(request.userId) !== String(req.user.id)) {
        return res.status(403).json({ error: 'Somente quem lançou a solicitação pode apagá-la.' });
      }
      if (String(request.status) !== 'Pendente') {
        return res.status(409).json({ error: 'Solicitações aprovadas ou reprovadas não podem ser apagadas.' });
      }

      const now = new Date().toISOString();
      const updated = await db('client_change_requests')
        .where({ id: request.id, empresa_id: companyId, status: 'Pendente' })
        .whereNull('deletedAt')
        .update({ deletedAt: now, deletedBy: String(req.user.id), updated_at: now });
      if (!updated) return res.status(409).json({ error: 'A solicitação não está mais disponível para exclusão.' });

      await registrarAuditoriaSistema(req, {
        acao: 'EXCLUIU_SOLICITACAO_ALTERACAO_CADASTRAL',
        modulo: 'Alteração de Cadastro de Clientes',
        registro_id: request.id,
        detalhes: `${req.user.name || req.user.id} apagou a solicitação pendente ${request.id}.`,
        dados_antes: request,
        dados_depois: { ...request, deletedAt: now, deletedBy: String(req.user.id) }
      });
      return res.json({ success: true, id: request.id });
    } catch (err) {
      console.error('Erro ao apagar alteração cadastral:', err);
      return res.status(500).json({ error: 'Erro ao apagar a solicitação de alteração cadastral.' });
    }
  });
};
