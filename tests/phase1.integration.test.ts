import { assertMissingTenantScope, resetSqliteDatabase } from './helpers/test-db';
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerAccount, verifyEmail, login, requestPasswordReset, resetPassword, changePassword } from '../src/lib/auth/auth-service';
import { getSessionByToken } from '../src/lib/auth/session';
import { requireWorkspaceAccess } from '../src/lib/auth/access';
import { disconnectPrisma, getAppPrisma, getSystemPrisma, withTenant } from '../src/lib/prisma';
import { seedAll } from '../prisma/seed-runtime';
import { permissionSeeds } from '../prisma/seed-data';
import { acceptInvitation, inviteMember, revokeInvitation } from '../src/lib/team/invitations';
import { changeMemberRoles, removeMember, suspendMember, transferSeat } from '../src/lib/team/members';
import { archiveRole, createRole, updateRole } from '../src/lib/team/roles';
import { archiveBuyer, createBuyer, getBuyer, listBuyers, restoreBuyer, updateBuyer } from '../src/lib/crm/buyers';
import { archiveContact, createContact, getContact } from '../src/lib/crm/contacts';
import { archiveCommunication, createCommunication, getCommunication, listCommunications } from '../src/lib/crm/communications';
import { getEntitlementSnapshot } from '../src/lib/subscriptions/entitlements';
import { adjustSeatQuantity } from '../src/lib/subscriptions/service';
import { hashPassword, passwordNeedsRehash, verifyPassword } from '../src/lib/passwords';

const PASSWORD = 'CorrectHorse!1';
const MEMBER_PASSWORD = 'MemberPass!2026';

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

async function resetDatabase(): Promise<void> {
  await resetSqliteDatabase();
}

async function rejectsWithCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.equal((error as { code?: string }).code, code);
    return true;
  });
}

function extractToken(text: string, pattern: RegExp): string {
  const match = text.match(pattern);
  assert.ok(match, 'Expected a token link in the queued email');
  return decodeURIComponent(match[1]);
}

async function registerVerified(input: {
  email: string;
  name?: string;
  accountType?: 'INDIVIDUAL' | 'COMPANY';
  mode?: 'FACTORY' | 'BUYING_HOUSE';
  companyName?: string;
}) {
  const accountType = input.accountType ?? 'INDIVIDUAL';
  const reg = await registerAccount({
    name: input.name ?? 'Test User',
    email: input.email,
    password: PASSWORD,
    accountType,
    mode: input.mode ?? 'FACTORY',
    companyName: input.companyName,
    countryCode: 'BD',
    baseCurrency: 'USD',
    timezone: 'Asia/Dhaka'
  });
  const verified = await verifyEmail(reg.verificationToken);
  return { ...reg, password: PASSWORD, verificationSessionToken: verified.session.token };
}

async function invitationToken(invitationId: string): Promise<string> {
  const invitation = await getSystemPrisma().workspaceInvitation.findUnique({
    where: { id: invitationId },
    select: { email: true }
  });
  assert.ok(invitation);
  const mail = await getSystemPrisma().mailOutbox.findFirst({
    where: { toEmail: invitation.email, category: 'TEAM_INVITATION' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(mail);
  return extractToken(mail.textBody, /\/invite\/([^\s]+)/);
}

async function acceptNewMember(invitationId: string, name: string) {
  const token = await invitationToken(invitationId);
  return acceptInvitation({ token, newAccount: { name, password: MEMBER_PASSWORD } });
}

async function roleMap(workspaceId: string) {
  const roles = await getSystemPrisma().role.findMany({
    where: { workspaceId },
    select: { id: true, key: true, name: true }
  });
  return new Map(roles.map((role) => [role.key, role]));
}

function roleId(map: Map<string, { id: string; key: string; name: string }>, key: string): string {
  const role = map.get(key);
  assert.ok(role, 'Expected seeded role ' + key);
  return role.id;
}

beforeEach(resetDatabase);

after(async () => {
  await disconnectPrisma();
});

test('auth: verification, password reset and session revocation work end to end', async () => {
  const email = 'alice@example.test';
  const reg = await registerAccount({
    name: 'Alice Rahman',
    email,
    password: PASSWORD,
    accountType: 'INDIVIDUAL',
    mode: 'FACTORY',
    countryCode: 'BD',
    baseCurrency: 'USD',
    timezone: 'Asia/Dhaka'
  });
  assert.equal(reg.companyWorkspaceId, null);
  assert.ok(reg.personalWorkspaceId);

  const personal = await getSystemPrisma().workspace.findUnique({
    where: { id: reg.personalWorkspaceId },
    include: { memberships: { include: { membershipRoles: { include: { role: true } } } } }
  });
  assert.equal(personal?.type, 'PERSONAL');
  assert.equal(personal?.mode, 'FACTORY');
  assert.ok(personal?.memberships[0]?.membershipRoles.some((item) => item.role.key === 'individual_owner'));

  await rejectsWithCode(login({ email, password: PASSWORD }), 'EMAIL_NOT_VERIFIED');

  const verified = await verifyEmail(reg.verificationToken);
  assert.ok(verified.session.token);

  const first = await login({ email, password: PASSWORD });
  const second = await login({ email, password: PASSWORD });
  assert.ok(await getSessionByToken(first.token));
  assert.ok(await getSessionByToken(second.token));

  await requestPasswordReset(email);
  const resetMail = await getSystemPrisma().mailOutbox.findFirst({
    where: { toEmail: email, category: 'AUTH_PASSWORD_RESET' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(resetMail);
  const resetToken = extractToken(resetMail.textBody, /reset-password\?token=([^\s&]+)/);

  const newPassword = 'NewCorrectHorse!2';
  await resetPassword(resetToken, newPassword);

  assert.equal(await getSessionByToken(first.token), null);
  assert.equal(await getSessionByToken(second.token), null);
  assert.equal(await getSessionByToken(verified.session.token), null);
  await rejectsWithCode(login({ email, password: PASSWORD }), 'INVALID_CREDENTIALS');
  await rejectsWithCode(resetPassword(resetToken, 'AnotherCorrect!3'), 'INVALID_RESET_TOKEN');

  const third = await login({ email, password: newPassword });
  const fourth = await login({ email, password: newPassword });
  const changed = await changePassword(reg.userId, newPassword, 'ChangedAgain!678', third.sessionId);
  assert.equal(changed.revokedSessions, 1);
  assert.ok(await getSessionByToken(third.token));
  assert.equal(await getSessionByToken(fourth.token), null);

  // Passwords use PBKDF2-HMAC-SHA256 via Web Crypto, tuned to stay inside the
  // Workers free-plan CPU budget. Hashes from before the D1 port (bcrypt,
  // Argon2id) are rejected; those accounts reset their password once.
  const legacyArgonHash =
    '$argon2id$v=19$m=19456,t=2,p=1$77ko+ULJYdlTqz/yj77xug$7PxtLPxAP3c0utjAt5cwHPb7JzjxveZLK/nR6gRWhsQ';
  const legacyBcryptHash = '$2a$12$8K9v31JYQNROwE1rpzVV.eTClYIFCeRPwPB4e/ny6B0.Ka8EpvBeO';
  assert.equal(await verifyPassword(legacyArgonHash, 'LegacyArgon2!2026'), false);
  assert.equal(await verifyPassword(legacyBcryptHash, 'LegacyArgon2!2026'), false);
  const freshHash = await hashPassword('FreshPassword!2026');
  assert.match(freshHash, /^pbkdf2-sha256\$30000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.equal(await verifyPassword(freshHash, 'FreshPassword!2026'), true);
  assert.equal(await verifyPassword(freshHash, 'AnotherPassword!2026'), false);
  assert.equal(await verifyPassword('not-a-valid-hash', 'FreshPassword!2026'), false);
  assert.equal(passwordNeedsRehash(freshHash), false);
  assert.equal(passwordNeedsRehash(legacyBcryptHash), true);

  // An account holding a pre-D1 hash cannot sign in and resets its password.
  const legacyEmail = 'legacy-hash@example.test';
  const legacyUser = await registerVerified({ email: legacyEmail });
  await getSystemPrisma().user.update({
    where: { id: legacyUser.userId },
    data: { passwordHash: legacyBcryptHash }
  });
  await rejectsWithCode(login({ email: legacyEmail, password: PASSWORD }), 'INVALID_CREDENTIALS');
  await requestPasswordReset(legacyEmail);
  const legacyResetMail = await getSystemPrisma().mailOutbox.findFirst({
    where: { toEmail: legacyEmail, category: 'AUTH_PASSWORD_RESET' },
    orderBy: { createdAt: 'desc' }
  });
  assert.ok(legacyResetMail);
  const legacyResetToken = extractToken(legacyResetMail.textBody, /reset-password\?token=([^\s&]+)/);
  await resetPassword(legacyResetToken, 'LegacyReset!2026');
  const relogged = await login({ email: legacyEmail, password: 'LegacyReset!2026' });
  assert.ok(relogged.token);
  const upgraded = await getSystemPrisma().user.findUniqueOrThrow({ where: { id: legacyUser.userId } });
  assert.match(upgraded.passwordHash, /^pbkdf2-sha256\$30000\$/);
  assert.equal(await verifyPassword(upgraded.passwordHash, 'LegacyReset!2026'), true);
});

test('auth: repeated failures from one email and IP are throttled without blocking another IP', async () => {
  const email = 'throttle@example.test';
  await registerVerified({ email });
  const ip = '198.51.100.10';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await rejectsWithCode(login({ email, password: 'WrongPassword!1' }, { ipAddress: ip }), 'INVALID_CREDENTIALS');
  }
  await rejectsWithCode(login({ email, password: PASSWORD }, { ipAddress: ip }), 'LOGIN_THROTTLED');
  const otherIp = await login({ email, password: PASSWORD }, { ipAddress: '198.51.100.11' });
  assert.ok(otherIp.token);
});

test('team: invitations reserve, assign and release seats; last owner is protected; transfer revokes sessions', async () => {
  const company = await registerVerified({
    email: 'owner@corp.test',
    name: 'Corp Owner',
    accountType: 'COMPANY',
    mode: 'BUYING_HOUSE',
    companyName: 'Corp Apparel'
  });
  const ws = company.companyWorkspaceId;
  assert.ok(ws);
  const roles = await roleMap(ws);
  const managerRoleId = roleId(roles, 'manager');
  const viewerRoleId = roleId(roles, 'viewer');

  const ownerMembership = await getSystemPrisma().workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId: ws, userId: company.userId } },
    include: { membershipRoles: { include: { role: true } }, assignedSeats: true }
  });
  assert.ok(ownerMembership);
  assert.equal(ownerMembership.status, 'ACTIVE');
  assert.ok(ownerMembership.assignedSeats.some((seat) => seat.status === 'ASSIGNED'));

  const inviteA = await inviteMember(company.userId, ws, { email: 'a@corp.test', roleIds: [managerRoleId] });
  const invitationA = await getSystemPrisma().workspaceInvitation.findUnique({
    where: { id: inviteA.invitationId },
    include: { seat: true }
  });
  assert.equal(invitationA?.status, 'PENDING');
  assert.equal(invitationA?.seat?.status, 'RESERVED');
  await rejectsWithCode(
    inviteMember(company.userId, ws, { email: 'a@corp.test', roleIds: [managerRoleId] }),
    'INVITATION_PENDING'
  );

  const acceptedA = await acceptNewMember(inviteA.invitationId, 'Member A');
  assert.equal(acceptedA.accountCreated, true);
  assert.ok(acceptedA.session?.token);
  const membershipA = await getSystemPrisma().workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId: ws, userId: acceptedA.userId } },
    include: { assignedSeats: true }
  });
  assert.ok(membershipA);
  assert.equal(membershipA.status, 'ACTIVE');
  assert.equal(membershipA.assignedSeats.length, 1);
  assert.equal(membershipA.assignedSeats[0].status, 'ASSIGNED');

  await rejectsWithCode(changeMemberRoles(company.userId, ws, ownerMembership.id, [managerRoleId]), 'LAST_OWNER');
  await rejectsWithCode(suspendMember(company.userId, ws, ownerMembership.id), 'LAST_OWNER');
  await rejectsWithCode(removeMember(company.userId, ws, ownerMembership.id), 'LAST_OWNER');

  const inviteB = await inviteMember(company.userId, ws, { email: 'b@corp.test', roleIds: [viewerRoleId] });
  const invitationB = await getSystemPrisma().workspaceInvitation.findUnique({
    where: { id: inviteB.invitationId },
    include: { seat: true }
  });
  assert.equal(invitationB?.seat?.status, 'RESERVED');
  const revokedB = await revokeInvitation(company.userId, ws, inviteB.invitationId);
  assert.equal(revokedB.status, 'REVOKED');
  assert.equal(revokedB.releasedSeat, true);
  const invitationBAfter = await getSystemPrisma().workspaceInvitation.findUnique({
    where: { id: inviteB.invitationId },
    include: { seat: true }
  });
  assert.equal(invitationBAfter?.status, 'REVOKED');
  assert.equal(invitationBAfter?.seat?.status, 'AVAILABLE');

  const inviteC = await inviteMember(company.userId, ws, { email: 'c@corp.test', roleIds: [viewerRoleId] });
  const acceptedC = await acceptNewMember(inviteC.invitationId, 'Member C');
  const membershipC = await getSystemPrisma().workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId: ws, userId: acceptedC.userId } },
    include: { assignedSeats: true }
  });
  assert.ok(membershipC);
  assert.ok(acceptedC.session?.token);
  const suspendedC = await suspendMember(company.userId, ws, membershipC.id, 'Seat transfer test');
  assert.equal(suspendedC.status, 'SUSPENDED');
  assert.equal(suspendedC.seatReleased, true);
  assert.equal(await getSessionByToken(acceptedC.session.token), null);
  const membershipCAfterSuspend = await getSystemPrisma().workspaceMembership.findUnique({
    where: { id: membershipC.id },
    include: { assignedSeats: true }
  });
  assert.equal(membershipCAfterSuspend?.status, 'SUSPENDED');
  assert.equal(membershipCAfterSuspend?.assignedSeats.length, 0);

  const inviteD = await inviteMember(company.userId, ws, { email: 'd@corp.test', roleIds: [viewerRoleId] });
  const acceptedD = await acceptNewMember(inviteD.invitationId, 'Member D');
  assert.ok(acceptedD.session?.token);
  const membershipD = await getSystemPrisma().workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId: ws, userId: acceptedD.userId } },
    include: { assignedSeats: true }
  });
  assert.ok(membershipD);
  assert.equal(membershipD.status, 'ACTIVE');

  const sourceSeatId = membershipA.assignedSeats[0].id;
  const transfer = await transferSeat(company.userId, ws, {
    sourceMembershipId: membershipA.id,
    targetMembershipId: membershipC.id
  });
  assert.equal(transfer.seatId, sourceSeatId);
  assert.ok(transfer.sourceRevokedSessions >= 1);
  assert.equal(await getSessionByToken(acceptedA.session!.token), null);
  const membershipAAfter = await getSystemPrisma().workspaceMembership.findUnique({
    where: { id: membershipA.id },
    include: { assignedSeats: true }
  });
  const membershipCAfter = await getSystemPrisma().workspaceMembership.findUnique({
    where: { id: membershipC.id },
    include: { assignedSeats: true }
  });
  assert.equal(membershipAAfter?.status, 'SUSPENDED');
  assert.equal(membershipAAfter?.assignedSeats.length, 0);
  assert.equal(membershipCAfter?.status, 'ACTIVE');
  assert.equal(membershipCAfter?.assignedSeats.length, 1);
  assert.equal(membershipCAfter?.assignedSeats[0].id, sourceSeatId);

  const increased = await adjustSeatQuantity(company.userId, ws, 6, 'Bulk hiring');
  assert.equal(increased.seatQuantity, 6);
  assert.equal(increased.changed, true);
  await rejectsWithCode(adjustSeatQuantity(company.userId, ws, 2, 'Too small'), 'SEAT_REDUCTION_BLOCKED');
  const decreased = await adjustSeatQuantity(company.userId, ws, 3, 'Right-sized');
  assert.equal(decreased.seatQuantity, 3);
});

test('rbac: seeded role matrix, custom roles, immutability and privilege escalation guard', async () => {
  const company = await registerVerified({
    email: 'owner@rbac.test',
    name: 'RBAC Owner',
    accountType: 'COMPANY',
    mode: 'FACTORY',
    companyName: 'RBAC Apparel'
  });
  const ws = company.companyWorkspaceId;
  assert.ok(ws);
  const roles = await roleMap(ws);
  const ownerRoleId = roleId(roles, 'owner');
  const managerRoleId = roleId(roles, 'manager');
  const viewerRoleId = roleId(roles, 'viewer');

  const allKeys = permissionSeeds.map((permission) => permission.key);
  const rolePermissions = async (id: string) =>
    (await getSystemPrisma().rolePermission.findMany({ where: { roleId: id }, select: { permissionKey: true } })).map(
      (row) => row.permissionKey
    );
  const ownerKeys = await rolePermissions(ownerRoleId);
  const managerKeys = await rolePermissions(managerRoleId);
  assert.equal(ownerKeys.length, allKeys.length);
  assert.ok(allKeys.every((key) => ownerKeys.includes(key)));
  assert.ok(managerKeys.includes('buyer.read'));
  for (const denied of ['team.manage', 'role.manage', 'department.manage', 'subscription.manage', 'license.manage', 'settings.manage']) {
    assert.ok(!managerKeys.includes(denied), 'Manager should not hold ' + denied);
  }

  const personal = await getSystemPrisma().workspace.findUnique({
    where: { id: company.personalWorkspaceId },
    include: { roles: { include: { rolePermissions: true } } }
  });
  assert.ok(personal);
  const individualRole = personal.roles.find((role) => role.key === 'individual_owner');
  assert.ok(individualRole);
  assert.ok(individualRole.rolePermissions.every((row) => !/^(team|role|department)\./.test(row.permissionKey)));
  assert.equal(personal.roles.length, 1);

  await rejectsWithCode(
    updateRole(company.userId, ws, ownerRoleId, { name: 'Renamed Owner', permissionKeys: allKeys }),
    'FORBIDDEN'
  );
  await rejectsWithCode(archiveRole(company.userId, ws, ownerRoleId), 'FORBIDDEN');

  const hrPermissions = ['team.read', 'team.manage', 'role.read', 'role.manage', 'department.read', 'department.manage', 'audit.read'];
  const hrRole = await createRole(company.userId, ws, {
    name: 'HR Admin',
    description: 'Can manage people and roles but not workspace settings.',
    permissionKeys: hrPermissions
  });
  const inviteHr = await inviteMember(company.userId, ws, { email: 'hr@rbac.test', roleIds: [hrRole.id] });
  await rejectsWithCode(archiveRole(company.userId, ws, hrRole.id), 'ROLE_IN_USE');
  const acceptedHr = await acceptNewMember(inviteHr.invitationId, 'HR Admin');
  assert.ok(acceptedHr.session?.token);
  const hrMembership = await getSystemPrisma().workspaceMembership.findUnique({
    where: { workspaceId_userId: { workspaceId: ws, userId: acceptedHr.userId } }
  });
  assert.ok(hrMembership);

  await rejectsWithCode(
    createRole(acceptedHr.userId, ws, { name: 'Escalated Role', permissionKeys: ['settings.manage'] }),
    'FORBIDDEN'
  );
  await rejectsWithCode(
    changeMemberRoles(acceptedHr.userId, ws, hrMembership.id, [ownerRoleId]),
    'FORBIDDEN'
  );
  const allowedRole = await createRole(acceptedHr.userId, ws, {
    name: 'Team Reader',
    permissionKeys: ['team.read', 'audit.read']
  });
  assert.ok(allowedRole.id);

  await changeMemberRoles(company.userId, ws, hrMembership.id, [viewerRoleId]);
  await archiveRole(company.userId, ws, hrRole.id);
  const archived = await getSystemPrisma().role.findUnique({ where: { id: hrRole.id }, select: { archivedAt: true } });
  assert.ok(archived?.archivedAt);
});

test('tenant isolation: direct workspace/ID access, search, create and RLS all stay inside the workspace', async () => {
  const companyA = await registerVerified({ email: 'owner@alpha.test', accountType: 'COMPANY', companyName: 'Alpha Apparel' });
  const companyB = await registerVerified({ email: 'owner@beta.test', accountType: 'COMPANY', companyName: 'Beta Apparel' });
  const wsA = companyA.companyWorkspaceId;
  const wsB = companyB.companyWorkspaceId;
  assert.ok(wsA);
  assert.ok(wsB);

  const buyerA = await createBuyer(companyA.userId, wsA, { code: 'A-001', name: 'Alpha Buyer', countryCode: 'US' });
  await createBuyer(companyB.userId, wsB, { code: 'B-001', name: 'Beta Buyer', countryCode: 'GB' });

  await rejectsWithCode(getBuyer(companyB.userId, wsA, buyerA.id), 'NOT_FOUND');
  await rejectsWithCode(getBuyer(companyA.userId, wsB, buyerA.id), 'NOT_FOUND');
  await rejectsWithCode(createBuyer(companyB.userId, wsA, { code: 'X-001', name: 'Injected Buyer' }), 'NOT_FOUND');
  await rejectsWithCode(
    requireWorkspaceAccess(companyB.userId, wsA, { permission: 'buyer.export', feature: 'module.crm', mode: 'read' }),
    'NOT_FOUND'
  );

  const betaSearch = await listBuyers(companyB.userId, wsB, { search: 'Alpha' });
  const alphaSearch = await listBuyers(companyA.userId, wsA, { search: 'Beta' });
  assert.equal(betaSearch.total, 0);
  assert.equal(alphaSearch.total, 0);
  assert.equal(betaSearch.items.length, 0);
  assert.equal(alphaSearch.items.length, 0);

  const viaWrongTenant = await withTenant(wsB, companyB.userId, (tx) =>
    tx.buyer.findUnique({ where: { id: buyerA.id } })
  );
  assert.equal(viaWrongTenant, null);
  // Without a tenant scope the app client refuses the query outright instead of
  // returning rows (SQLite has no row level security; the guard replaces it).
  await assertMissingTenantScope(getAppPrisma(), 'buyers');
});

test('CRM: duplicate detection, archive/restore, primary contact rules and communication links', async () => {
  const company = await registerVerified({ email: 'owner@crm.test', accountType: 'COMPANY', companyName: 'CRM Apparel' });
  const ws = company.companyWorkspaceId;
  assert.ok(ws);

  const buyer1 = await createBuyer(company.userId, ws, { code: 'buy-001', name: 'Acme Apparel' });
  const buyer1View = await getBuyer(company.userId, ws, buyer1.id);
  assert.equal(buyer1View.code, 'BUY-001');
  await rejectsWithCode(createBuyer(company.userId, ws, { code: 'BUY-001', name: 'Different Name' }), 'BUYER_CODE_TAKEN');
  await rejectsWithCode(createBuyer(company.userId, ws, { code: 'BUY-002', name: 'acme apparel' }), 'BUYER_NAME_TAKEN');

  const buyer2 = await createBuyer(company.userId, ws, { code: 'BUY-002', name: 'Beacon Retail' });
  await archiveBuyer(company.userId, ws, buyer1.id);
  const activeList = await listBuyers(company.userId, ws, { status: 'ACTIVE' });
  assert.equal(activeList.items.some((item) => item.id === buyer1.id), false);
  const allList = await listBuyers(company.userId, ws, { status: 'ALL' });
  assert.equal(allList.items.some((item) => item.id === buyer1.id), true);
  await rejectsWithCode(
    updateBuyer(company.userId, ws, buyer1.id, { code: 'BUY-001', name: 'Acme Apparel' }),
    'BUYER_ARCHIVED'
  );

  const buyer3 = await createBuyer(company.userId, ws, { code: 'BUY-003', name: 'Acme Apparel' });
  await rejectsWithCode(restoreBuyer(company.userId, ws, buyer1.id), 'BUYER_NAME_TAKEN');

  const contact1 = await createContact(company.userId, ws, 'BUYER', buyer2.id, {
    name: 'Jane Buyer',
    email: 'jane@beacon.test',
    isPrimary: true
  });
  const contact2 = await createContact(company.userId, ws, 'BUYER', buyer2.id, {
    name: 'John Buyer',
    email: 'john@beacon.test',
    isPrimary: true
  });
  assert.equal((await getContact(company.userId, ws, 'BUYER', contact1.id)).isPrimary, false);
  assert.equal((await getContact(company.userId, ws, 'BUYER', contact2.id)).isPrimary, true);
  await archiveContact(company.userId, ws, 'BUYER', contact2.id);
  const archivedContact = await getContact(company.userId, ws, 'BUYER', contact2.id);
  assert.equal(archivedContact.isActive, false);
  assert.equal(archivedContact.isPrimary, false);

  await archiveBuyer(company.userId, ws, buyer2.id);
  await rejectsWithCode(
    createContact(company.userId, ws, 'BUYER', buyer2.id, { name: 'Blocked Contact' }),
    'CRM_PARENT_ARCHIVED'
  );

  const communication = await createCommunication(company.userId, ws, {
    type: 'EMAIL',
    direction: 'OUTBOUND',
    occurredAt: new Date(),
    subject: 'Introduction',
    summary: 'Introduced the new collection.',
    links: [{ targetType: 'BUYER', targetId: buyer3.id }]
  });
  const detail = await getCommunication(company.userId, ws, communication.id);
  assert.equal(detail.links.length, 1);
  assert.equal(detail.links[0].targetId, buyer3.id);
  const activeComms = await listCommunications(company.userId, ws, { status: 'ACTIVE' });
  assert.equal(activeComms.items.some((item) => item.id === communication.id), true);
  await archiveCommunication(company.userId, ws, communication.id);
  const afterArchive = await listCommunications(company.userId, ws, { status: 'ACTIVE' });
  assert.equal(afterArchive.items.some((item) => item.id === communication.id), false);
  const allComms = await listCommunications(company.userId, ws, { status: 'ALL' });
  assert.equal(allComms.items.some((item) => item.id === communication.id), true);

  const allAudit = await getSystemPrisma().auditLog.findMany({ where: { workspaceId: ws }, select: { action: true } });
  assert.ok(allAudit.some((row) => row.action === 'crm.buyer_archived'));
  assert.ok(allAudit.some((row) => row.action === 'crm.contact_created'));
  assert.ok(allAudit.some((row) => row.action === 'crm.communication_archived'));
});

test('entitlements: active, trial, grace and expired states follow the database policy and block writes appropriately', async () => {
  const company = await registerVerified({ email: 'owner@plans.test', accountType: 'COMPANY', companyName: 'Plans Apparel' });
  const ws = company.companyWorkspaceId;
  assert.ok(ws);
  const subscription = await getSystemPrisma().subscription.findFirst({ where: { workspaceId: ws } });
  assert.ok(subscription);

  const updateSubscription = (data: Record<string, unknown>) =>
    getSystemPrisma().subscription.update({ where: { id: subscription.id }, data });

  await updateSubscription({
    status: 'ACTIVE',
    trialEnd: null,
    graceEndsAt: null,
    currentPeriodEnd: daysFromNow(30)
  });
  let snapshot = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(snapshot.subscription?.effectiveStatus, 'ACTIVE');
  assert.equal(snapshot.access.read, true);
  assert.equal(snapshot.access.writes, true);
  assert.equal(snapshot.access.invites, true);

  await updateSubscription({ status: 'TRIALING', trialEnd: daysFromNow(5), graceEndsAt: null });
  snapshot = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(snapshot.subscription?.effectiveStatus, 'TRIALING');
  assert.equal(snapshot.access.read, true);
  assert.equal(snapshot.access.writes, true);
  assert.equal(snapshot.access.invites, true);

  await updateSubscription({ status: 'TRIALING', trialEnd: daysFromNow(-1) });
  snapshot = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(snapshot.subscription?.effectiveStatus, 'EXPIRED');
  assert.equal(snapshot.access.read, true);
  assert.equal(snapshot.access.writes, false);
  assert.equal(snapshot.access.invites, false);
  const readable = await listBuyers(company.userId, ws);
  assert.equal(readable.total, 0);
  await rejectsWithCode(
    createBuyer(company.userId, ws, { code: 'EXP-1', name: 'Blocked Buyer' }),
    'SUBSCRIPTION_ACCESS'
  );

  await updateSubscription({ status: 'GRACE', trialEnd: null, graceEndsAt: daysFromNow(2) });
  snapshot = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(snapshot.subscription?.effectiveStatus, 'GRACE');
  assert.equal(snapshot.access.read, true);
  assert.equal(snapshot.access.writes, true);
  assert.equal(snapshot.access.invites, false);
  assert.equal(snapshot.access.newOrders, false);
  assert.equal(snapshot.access.automation, false);

  await updateSubscription({ status: 'ACTIVE', trialEnd: null, graceEndsAt: null, currentPeriodEnd: daysFromNow(30) });
  snapshot = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(snapshot.subscription?.effectiveStatus, 'ACTIVE');
  assert.equal(snapshot.access.writes, true);

  await updateSubscription({ status: 'CANCELLED', currentPeriodEnd: daysFromNow(-1) });
  snapshot = await getEntitlementSnapshot(getSystemPrisma(), ws);
  assert.equal(snapshot.subscription?.effectiveStatus, 'EXPIRED');
  assert.equal(snapshot.access.read, true);
  assert.equal(snapshot.access.writes, false);
});