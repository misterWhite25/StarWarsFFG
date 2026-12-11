const operationField = {create: 'data', update: 'updates', delete: 'ids'};

// Foundry v14 prepares each operation before dispatch and skips entries vetoed by a local hook.
// At the end of preparation, cancel the entire request if any required document was skipped.
export function applyDocumentBatch(operations, rejectedMessage) {
  const counts = operations.map(op => op[operationField[op.action]].length);
  operations[Symbol.iterator] = function* () {
    yield* Array.prototype.values.call(this);
    if (this.some((op, i) => op[operationField[op.action]].length !== counts[i])) {
      throw Error(rejectedMessage());
    }
  };
  return foundry.documents.modifyBatch(operations);
}
