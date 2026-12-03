exports.up = async function up(knex) {
  const tableName = 'client_change_requests';
  if (!(await knex.schema.hasTable(tableName))) return;

  const columns = {
    reviewedBy: table => table.string('reviewedBy').nullable(),
    reviewerName: table => table.string('reviewerName').nullable(),
    reviewedAt: table => table.timestamp('reviewedAt').nullable(),
    deletedBy: table => table.string('deletedBy').nullable(),
    deletedAt: table => table.timestamp('deletedAt').nullable()
  };

  for (const [column, addColumn] of Object.entries(columns)) {
    if (!(await knex.schema.hasColumn(tableName, column))) {
      await knex.schema.table(tableName, addColumn);
    }
  }
};

// Migração deliberadamente não destrutiva: avaliações e históricos são preservados.
exports.down = async function down() {};
