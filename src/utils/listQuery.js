export function getListSort(query, sortOptions, fallback) {
  const requestedSort = typeof query.sort === "string" ? query.sort : "";
  const sort = sortOptions[requestedSort] || sortOptions[fallback];
  return { ...sort };
}
