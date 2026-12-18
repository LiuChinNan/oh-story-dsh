'use strict';

/**
 * Store routing: which store a scope, an operation or a transaction targets.
 */

const { STORE_PREFIX } = require('./author-memory-contract.js');
const { requireCondition } = require('./author-memory-utils.js');


function idStore(itemId) {
  return itemId.startsWith(STORE_PREFIX.book) ? 'book' : 'project';
}


function scopeStoreKind(scope) {
  return scope.level === 'book' ? 'book' : 'project';
}


function storeKindLabel(kind) {
  return kind === 'book' ? '书级（BP）' : '项目级（AP）';
}


function operationStoreKind(operation, label) {
  const action = operation.action;
  if (action === 'forget') {
    return idStore(operation.item_id);
  }
  const preference = operation.preference;
  const kind = scopeStoreKind(preference.scope);
  if (action === 'remember') {
    return kind;
  }
  for (const oldId of operation.old_ids) {
    requireCondition(
      idStore(oldId) === kind,
      `${label} replace 不能跨 store：${oldId} 在${storeKindLabel(idStore(oldId))}，新条目范围属于${storeKindLabel(kind)}；` +
        '跨 store 改版拆成 forget＋remember，存量 book 条目先 migrate'
    );
  }
  return kind;
}


function transactionStoreKind(transaction) {
  const kinds = new Set(
    transaction.operations.map((op, index) => operationStoreKind(op, `transaction.operations[${index}]`))
  );
  requireCondition(
    kinds.size === 1,
    '一份事务只能写一个 store：项目级（global/genre/workflow 范围或 AP 编号）与书级（book 范围或 BP 编号）的操作要分开提交'
  );
  return [...kinds][0];
}

module.exports = { idStore, operationStoreKind, scopeStoreKind, storeKindLabel, transactionStoreKind };
