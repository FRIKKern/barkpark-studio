export const isProductionDataset = (dataset) => dataset.trim().toLowerCase() === 'production'

export function seedWriteRefusal(dataset, variable = 'BARKPARK_DATASET') {
  if (dataset && isProductionDataset(dataset)) return `${variable} resolves to production. Seed writes to production are refused. Set ${variable} to a test dataset.`
  // The dataset is interpolated in URLs as one segment. An empty segment or URL
  // syntax could route a write somewhere other than the dataset we checked.
  if (!dataset || /[^\w~-]/.test(dataset)) return `${variable} must be a dataset name for seed writes.`
}

export function requireSeedWriteDataset(dataset, variable) {
  const refusal = seedWriteRefusal(dataset, variable)
  if (refusal) throw new Error(refusal)
  return dataset
}
