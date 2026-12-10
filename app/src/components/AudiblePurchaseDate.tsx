/** Acquisition evidence stays separate from the reading dates entered in review. */
export function AudiblePurchaseDate({ purchaseDate }: { purchaseDate?: string }) {
  if (!purchaseDate || !Number.isFinite(Date.parse(purchaseDate))) return null;
  const label = new Date(purchaseDate).toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
  return <p className="small muted">Purchased <time dateTime={purchaseDate}>{label}</time></p>;
}
