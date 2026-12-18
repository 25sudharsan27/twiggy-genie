type Props = { preview: any; showActions: boolean; onConfirm: () => void; onDecline: () => void };

/** The order summary Genie must show before placing; Yes sends an explicit "yes" turn. */
export function OrderPreviewCard({ preview, showActions, onConfirm, onDecline }: Props) {
  return (
    <div className="preview">
      <b>Confirm order · {preview.restaurant.name}</b>
      {preview.items.map((i: any) => (
        <div key={i.dish_id} className="row"><span>{i.qty} × {i.name}</span><span>₹{i.line_total}</span></div>
      ))}
      <div className="row muted"><span>Delivery + taxes</span><span>₹{preview.delivery_fee + preview.taxes}</span></div>
      <div className="row"><b>Total</b><b>₹{preview.total}</b></div>
      <div className="muted">ETA ~{preview.eta_minutes} min · valid 5 min</div>
      {preview.warnings?.map((w: string) => <div key={w} className="warnline">⚠ {w}</div>)}
      {showActions && (
        <div className="btns">
          <button className="primary" onClick={onConfirm}>Yes, place it</button>
          <button onClick={onDecline}>Not yet</button>
        </div>
      )}
    </div>
  );
}
