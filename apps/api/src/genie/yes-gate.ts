import { HIGH_VALUE_THRESHOLD, isAffirmative } from '../guardrails';

type GateState = { confirmationId?: string; highValue?: boolean; yesCount: number };
type GateError = { error: { code: string; message: string } };

/**
 * Human-in-the-loop check for the agent: place_order only goes through if the *user* said yes
 * (twice for high-value orders) after the preview with that exact confirmation_id was shown.
 * State is per user and in memory, which is fine for a single-node demo.
 */
export class YesGate {
  private static states = new Map<number, GateState>();
  private state: GateState;

  constructor(userId: number, lastUserMessage: string) {
    this.state = YesGate.states.get(userId) ?? { yesCount: 0 };
    YesGate.states.set(userId, this.state);
    const yes = isAffirmative(lastUserMessage);
    if (yes && this.state.confirmationId) this.state.yesCount++;
    else if (!yes) this.state.yesCount = 0;
  }

  /** Returns an error result if placing is not allowed yet, otherwise null. */
  check(confirmationId: string): GateError | null {
    const s = this.state;
    if (!s.confirmationId || confirmationId !== s.confirmationId)
      return { error: { code: 'NOT_CONFIRMED', message: 'No matching preview was shown to the user. Call preview_order and ask the user.' } };
    if (s.yesCount < 1) return { error: { code: 'AWAITING_USER_YES', message: 'The user has not said yes yet. Show the preview and wait for their reply.' } };
    if (s.highValue && s.yesCount < 2)
      return { error: { code: 'HIGH_VALUE_SECOND_YES', message: `Total is above ₹${HIGH_VALUE_THRESHOLD}. Ask the user to confirm once more.` } };
    return null;
  }

  get highValue() { return !!this.state.highValue; }

  onPreview(confirmationId: string, highValue: boolean) { Object.assign(this.state, { confirmationId, highValue, yesCount: 0 }); }
  onPlaced() { Object.assign(this.state, { confirmationId: undefined, highValue: false, yesCount: 0 }); }
  /** Any cart edit invalidates the shown preview. */
  onCartChanged() { this.state.confirmationId = undefined; }
}
