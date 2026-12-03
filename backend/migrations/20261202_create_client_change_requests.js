exports.up = async function up(knex) {
  const tableName = 'client_change_requests';
  if (await knex.schema.hasTable(tableName)) return;

  await knex.schema.createTable(tableName, table => {
    table.string('id').primary();
    table.string('empresa_id').notNullable();
    table.string('unitId').notNullable();
    table.string('userId').notNullable();
    table.string('sellerName').notNullable();
    table.string('clientCode').notNullable();
    table.string('fantasyName').notNullable();
    table.string('legalName').notNullable();
    table.boolean('changeAddress').notNullable().defaultTo(false);
    table.boolean('changeCnpj').notNullable().defaultTo(false);
    table.boolean('changeLegalName').notNullable().defaultTo(false);
    table.boolean('changeOther').notNullable().defaultTo(false);
    table.text('newAddress').nullable();
    table.string('newCnpj').nullable();
    table.string('newLegalName').nullable();
    table.text('otherDescription').nullable();
    table.boolean('keepCurrentPaymentTerms').notNullable();
    table.text('newPaymentTerms').nullable();
    table.text('cnpjAttachmentUrl').nullable();
    table.string('cnpjAttachmentName').nullable();
    table.string('cnpjAttachmentMime').nullable();
    table.string('status').notNullable().defaultTo('Pendente');
    table.string('reviewedBy').nullable();
    table.string('reviewerName').nullable();
    table.timestamp('reviewedAt').nullable();
    table.string('deletedBy').nullable();
    table.timestamp('deletedAt').nullable();
    table.timestamp('created_at').defaultTo(knex.fn.now());
    table.timestamp('updated_at').defaultTo(knex.fn.now());
    table.index(['empresa_id', 'created_at'], 'client_change_company_created_idx');
    table.index(['empresa_id', 'userId'], 'client_change_company_user_idx');
    table.index(['empresa_id', 'clientCode'], 'client_change_company_client_idx');
  });
};

// Migração deliberadamente não destrutiva: solicitações ficam preservadas em rollback.
exports.down = async function down() {};
