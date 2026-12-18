import type { Cart } from '../types';

export function CartPanel({ cart }: { cart: Cart | null }) {
  return (
    <div className="card cart">
      <h3>🛒 Cart</h3>
      {!cart?.items.length ? (
        <p className="muted">Empty. Ask Genie to add something.</p>
      ) : (
        <>
          <div className="muted">{cart.restaurant?.name}{cart.restaurant && !cart.restaurant.open_now && ' · closed'}</div>
          {cart.items.map((i) => (
            <div key={i.dish_id} className="row"><span><i className={'dot ' + i.diet} />{i.qty} × {i.name}</span><span>₹{i.line_total}</span></div>
          ))}
          <div className="row"><b>Subtotal</b><b>₹{cart.subtotal}</b></div>
          {cart.within_budget === false && <div className="warnline">Over your budget</div>}
        </>
      )}
    </div>
  );
}
