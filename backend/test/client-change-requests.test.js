const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cwd = process.cwd();
const root = fs.existsSync(path.join(cwd, 'js')) ? cwd : path.resolve(cwd, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

test('módulo usa tabela nova e migração não destrutiva', () => {
  const migration = read('backend/migrations/20261202_create_client_change_requests.js');
  const route = read('backend/src/client-change-requests.js');
  assert.match(migration, /createTable\(tableName/);
  assert.match(migration, /client_change_requests/);
  assert.match(migration, /keepCurrentPaymentTerms/);
  assert.match(migration, /cnpjAttachmentUrl/);
  const down = migration.slice(migration.indexOf('exports.down'));
  assert.doesNotMatch(down, /dropTable|dropColumn|\.delete\(|\.del\(/);
  assert.doesNotMatch(route, /db\(['"]clients['"]\).*update|app_kv_store.*update/s);
});

test('servidor valida cliente, alterações, pagamento e anexo opcional', () => {
  const route = read('backend/src/client-change-requests.js');
  assert.match(route, /getMergedGlobalStoreValue\(companyId, 'clientes_importador_sistema'\)/);
  assert.match(route, /Confirme que o cliente localizado está correto/);
  assert.match(route, /Selecione pelo menos uma informação que será alterada/);
  assert.match(route, /Informe a nova forma de pagamento/);
  assert.match(route, /application\/pdf/);
  assert.match(route, /cnpjAttachmentUrl: cnpjAttachmentUrl \|\| null/);
  assert.match(route, /status: 'Pendente'/);
});

test('listagem respeita empresa e hierarquia de usuários', () => {
  const route = read('backend/src/client-change-requests.js');
  assert.match(route, /where\(\{ empresa_id: companyId \}\)/);
  assert.match(route, /getPermittedSellerIds\(req\.user, db\)/);
  assert.match(route, /whereIn\('userId', allowedUserIds\)/);
  assert.match(route, /limit\(limit\)/);
  assert.match(route, /offset\(\(page - 1\) \* limit\)/);
});

test('página contém busca, confirmação e campos condicionais solicitados', () => {
  const page = read('pages/alteracao-clientes.html');
  assert.match(page, /id="client-change-code"/);
  assert.match(page, /id="client-change-fantasy"/);
  assert.match(page, /id="client-change-legal"/);
  assert.match(page, /id="client-change-confirmed"/);
  assert.match(page, /id="client-change-type-address"/);
  assert.match(page, /id="client-change-type-cnpj"/);
  assert.match(page, /id="client-change-type-legal"/);
  assert.match(page, /id="client-change-type-other"/);
  assert.match(page, /accept="application\/pdf,image\/\*,\.pdf"/);
  assert.match(page, /Manter formas atuais/);
  assert.match(page, /Informar nova forma/);
});

test('frontend consulta a base existente, preserva rascunho e limpa só no sucesso', () => {
  const script = read('js/client-change-requests-20261202.js');
  const drafts = read('js/form-drafts-20261106.js');
  assert.match(script, /ClientesImportadosOperacoes\.findImportedClientByCode/);
  assert.match(script, /App\.fetchFromApi\('\/api\/client-change-requests'/);
  assert.match(script, /await App\.fetchFromApi[\s\S]+form\.reset\(\)/);
  assert.match(script, /FormDrafts\.save\(form\)/);
  assert.match(drafts, /'client-change-form'/);
});

test('nova página é separada, responsiva e acessível no menu de clientes', () => {
  const index = read('index.html');
  const page = read('pages/alteracao-clientes.html');
  assert.match(index, /id="menu-alteracao-clientes"/);
  assert.match(index, /id="view-alteracao-clientes"/);
  assert.match(index, /js\/client-change-requests-20261202\.js/);
  assert.match(page, /@media \(max-width:760px\)/);
  assert.match(page, /Esta solicitação não modifica o cadastro original automaticamente/);
});

test('importador passa a reconhecer razão social sem poluir a tabela principal', () => {
  const compatibility = read('js/compatibilidade-consolidada.js');
  assert.match(compatibility, /key: 'razaoSocial', label: 'Razão Social'.*hidden: true/);
  assert.match(compatibility, /const IMPORT_FIELDS = \[\.\.\.VISIBLE_FIELDS, \.\.\.HIDDEN_FIELDS\]/);
});

test('dossiê destaca alterações e disponibiliza documento do CNPJ', () => {
  const page = read('pages/alteracao-clientes.html');
  const script = read('js/client-change-requests-20261202.js');
  assert.match(page, /id="client-change-dossier-modal"/);
  assert.match(page, /client-change-dossier-change[\s\S]*color:#ef4444/);
  assert.match(page, /Foto ou PDF do CNPJ/);
  assert.match(script, /function openDossier/);
  assert.match(script, /Abrir foto\/PDF do CNPJ/);
  assert.match(script, /data-client-change-id/);
});

test('avaliação é restrita ao patrimônio ou administrador e não altera cadastro original', () => {
  const route = read('backend/src/client-change-requests.js');
  assert.match(route, /responsavelequipamentos/);
  assert.match(route, /responsavelpelopatrimonio/);
  assert.match(route, /isAdminUser\(user\)/);
  assert.match(route, /app\.patch\('\/api\/client-change-requests\/:id\/status'/);
  assert.match(route, /\['Aprovado', 'Reprovado'\]/);
  assert.match(route, /where\(\{ id: request\.id, empresa_id: request\.empresa_id, status: 'Pendente' \}\)/);
  assert.doesNotMatch(route, /db\(['"]clients['"]\).*update|app_kv_store.*update/s);
});

test('somente autor apaga solicitação pendente e exclusão preserva auditoria', () => {
  const route = read('backend/src/client-change-requests.js');
  const migration = read('backend/migrations/20261203_add_client_change_review.js');
  assert.match(route, /Somente quem lançou a solicitação pode apagá-la/);
  assert.match(route, /Solicitações aprovadas ou reprovadas não podem ser apagadas/);
  assert.match(route, /deletedAt: now, deletedBy/);
  assert.match(route, /EXCLUIU_SOLICITACAO_ALTERACAO_CADASTRAL/);
  assert.match(migration, /reviewedBy/);
  assert.match(migration, /deletedAt/);
  const down = migration.slice(migration.indexOf('exports.down'));
  assert.doesNotMatch(down, /dropTable|dropColumn|\.delete\(|\.del\(/);
});
