# 06 — Subscription, license, and seat management design

**Status:** Draft for review.

## 1. Definitions

- **Seat quantity** — number of user licenses purchased under a workspace subscription.
- **LicenseSeat** — one materialized seat. Status: AVAILABLE, RESERVED, ASSIGNED, REVOKED.
- **Active employee** — a workspace membership with status ACTIVE. The company owner/admin also consumes a seat.
- **Reserved seat** — a seat held for a pending invitation. The reservation has an expiry.
- **Available license** — seat quantity minus assigned seats minus reserved seats. This is what the team screen shows.
- **Reassignment / transfer** — revoking one membership's seat assignment and assigning that seat (or another available seat) to another membership in the same workspace.

Example from the brief:

~~~text
Company: ABC Garments Ltd.
Subscription: Business Plan
Purchased licenses: 20
Active employees: 17
Reserved invitations: 0
Available licenses: 3
Billing: Yearly
Renewal date: configured by subscription period
~~~

The counts are derived from LicenseSeat and Membership records, not stored as stale counters alone.

## 2. How licences are purchased

### Individual workspace
- An individual plan includes one personal seat.
- There is no employee invitation UI and no corporate seat management.
- The personal workspace is private to that user. Joining a company does not move or reveal it.

### Corporate workspace
- The plan version defines allowed seat bounds and included seats.
- The company subscription records the total purchased seat quantity.
- Optional additional seats are recorded as an extra-seat add-on with quantity and configured price.
- The dashboard can present 5, 10, 20, 50, 100, or a custom quantity if the plan allows that quantity; this is UI configuration plus a quantity input, not hardcoded packages.
- The subscription price snapshot includes the base plan and extra-seat lines. Seat increase creates a billing event; proration policy is configurable.

## 3. Invitation and assignment flow

1. Owner/admin opens Team → Invite.
2. Enters email, role(s), optional department, and optional start message.
3. Server checks: inviter permission, active subscription, plan module/seat max, available seat, duplicate membership/invitation, and valid role scope.
4. A seat is reserved for the invitation with a configurable reservation window.
5. An invitation token is stored hashed, with inviter, expiry, role, workspace, and seat reference.
6. Invitee signs in or registers, accepts, and the membership is created/activated.
7. Seat becomes ASSIGNED to that membership; invitation becomes ACCEPTED.
8. If the invitation expires, is revoked, or the invitee declines, the reservation is released.

Invitations are single-use. Re-sending an expired invitation creates a new token and revalidates seats. A company cannot invite an employee into a personal workspace; only corporate workspaces have team seats.

## 4. Deactivation, transfer, and owner continuity

### Deactivate an employee

- Owner/admin sets membership to SUSPENDED or REMOVED with a reason.
- The session is revoked; access ends immediately.
- The assigned seat is released (or explicitly returned to the pool) after confirmation.
- The former employee's historical ownership, follow-ups, approvals, and audit entries remain visible as history.
- Reassignment is possible only inside the same workspace.

### Transfer a licence

- Choose a source membership (or an available/reserved seat) and a target membership/invitation.
- The server checks both records belong to the same workspace and that the source is not the last active Owner.
- The old assignment is closed with a timestamp and reason; the new assignment is created.
- The target's access begins only after the action completes and the authorization cache is refreshed.
- Every assignment change writes an AuditLog and a license event.

### Owner continuity

- A workspace must always have at least one active Owner/Administrator.
- Ownership transfer must assign another active member as Owner before the current owner can be removed or demoted.
- The subscription belongs to the company workspace, so the plan and licence pool remain with the company when an administrator changes.
- A support admin cannot transfer ownership without a specific grant and audit.

## 5. Seat status rules

| Action | Seat effect |
|---|---|
| Invite employee | AVAILABLE -> RESERVED (or a new seat from purchased quantity) |
| Invitation accepted | RESERVED -> ASSIGNED |
| Invitation expires/revoked/declined | RESERVED -> AVAILABLE |
| Employee suspended/removed | ASSIGNED -> AVAILABLE after confirmation |
| Licence transferred | source assignment revoked; target assignment created |
| Subscription expires | Assignments remain for read-only continuity; no new assignments/reservations |
| Subscription reactivated | Existing assignments remain; available seats are usable again |
| Seat quantity reduced | Allowed only if new quantity is not below active + reserved seats; otherwise blocked/scheduled |
| Subscription cancelled at period end | No new invitations after period end; access becomes read-only |

If a workspace's seat quantity is lowered below active employees during an administrative correction, the system flags the excess. It does not silently deactivate employees.

## 6. Corporate vs individual versus mixed membership

- A user can belong to a personal workspace and one or more company workspaces.
- Each company membership consumes a seat in that company's pool. A user being in another company's workspace does not consume or share that company's licences.
- Personal workspace data is never included in company reports, searches, or administrator views.
- If an employee is removed from a company, they retain their personal workspace and any other memberships.
- The workspace switcher lists only workspaces where the user has an active membership; suspended or removed workspaces are not selectable.

## 7. Plan and seat limit relationship

- The plan version defines included seats and a maximum (if any).
- Subscription total seats = included seats + purchased extra seats.
- Purchase/increase requests are rejected if the total would exceed the configured maximum or if the workspace subscription is in a state that does not allow expansion.
- Downgrading a plan schedules a new plan version and validates seats and active orders at the effective date. It never deletes history.
- An invitation attempt with no available license returns a clear LIMIT_REACHED response and offers “Buy extra licences” (if allowed) or “Deactivate a member” to authorized admins. Unauthorized members see no sensitive count.
- Active-order limits and seat limits are separate quotas; one does not imply the other.

## 8. Renewal and seat billing

- Renewal invoice includes current plan and extra seats; the invoice lines snapshot quantities and prices.
- Seat added mid-period: charge follows configured proration policy (prorated immediately or next cycle). The seat becomes usable only after the required payment/authorization rule is met, unless policy permits billing in arrears.
- Seat removed at renewal: price reduces on the next invoice after active/reserved counts allow.
- Failed payment does not instantly remove access. Grace policy applies to the whole workspace.
- A yearly subscription can carry a configurable discount or coupon. The invoice stores the discount snapshot so a later plan change does not rewrite history.

## 9. Admin and support controls

Company Owner:
- Invite/resend/revoke invitations.
- Assign roles and departments.
- Suspend/reactivate/remove employees.
- Transfer a licence between employees.
- Buy additional seats; schedule seat reduction.
- View active/reserved/available counts and audit history.

Platform Support:
- See licence counts only through authorized support access.
- Can diagnose “no seat available” or stale invitation issues.
- Can extend an invitation or apply a support correction only with a support grant and audit.
- Cannot silently add seats without a billing/subscription event.

## 10. Test cases that must pass in Phase 1

1. At seat limit, invitation creation is blocked; existing sessions stay active.
2. Concurrent invitations cannot reserve the same seat.
3. Expired invitation releases the seat.
4. Deactivating a member releases the seat and revokes their session.
5. A licence transfer across workspaces is rejected.
6. Removing the last Owner is rejected.
7. A user can switch between a company workspace and their personal workspace; no company admin sees the personal workspace.
8. Effective membership and seat counts match the Team screen after invite, accept, suspend, reactivate, and transfer.
9. Expired subscription blocks new invitations but preserves existing data access policy.
10. Seat reduction below active/reserved count is rejected and explains why.
