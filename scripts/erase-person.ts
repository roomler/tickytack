/**
 * Erase a person on a request by email, as the Data Deletion page promises (`DataDeletionView.vue`):
 * their account, every membership, their time entries in every org, the emails sent to them and the
 * invitations addressed to them. Each org they leave keeps an active admin, and one nobody active is
 * left in is deleted with everything in it. The rules are Facebook's data-deletion callback's:
 * `packages/services/src/biz/identity/erasure.service.ts`.
 *
 *   MONGODB_URI=… bun run scripts/erase-person.ts <email>                # DRY RUN (default): what would go
 *   MONGODB_URI=… bun run scripts/erase-person.ts <email> --execute      # erase
 *   … --show-emails     addresses unmasked in the output
 *   … --leave-billed    erase even where an org Stripe still bills is left without an active member
 *
 * In production, in the app pod (never in mongodb-0), which has `MONGODB_URI`; back up first
 * (docs/deployment.md, "Database access"):
 *
 *   kubectl -n tickytack exec deploy/tickytack -- sh -c 'cd /app && bun run scripts/erase-person.ts <email>'
 *
 * Only for a request that came from that address, or one otherwise proven to be the person's.
 *
 * `--execute` records the request first, with the ids it erases (never the address): should the run
 * be cut short, or a backup taken before it ever be restored, the API erases them again when it next
 * starts (`reapplyErasures`). It erases, then waits until the API's session cache has let go of the
 * erased sessions (`SESSION_VALIDITY_TTL_MS`, 30 s, plus a margin; `--settle-seconds` to change it)
 * and sweeps again what a request on one of them could have written meanwhile. Last, it marks the
 * request completed and prints its confirmation code, for the reply to the person, who can look it
 * up at /deletion-status.
 *
 * An org whose last active admin they are, with nobody active left, is deleted; one Stripe still
 * bills cannot be, so `--execute` refuses until its subscription is cancelled in Stripe (or
 * `--leave-billed` says to erase the person anyway and leave that org without an active member).
 */
import { config } from '../packages/config/src'
// The db package's own mongoose: the one its models are registered on.
import { mongoose } from '../packages/db/src/connection'
import { Identity, Org } from '../packages/db/src/models/index'
import { SESSION_VALIDITY_TTL_MS } from '../packages/services/src/biz/identity/session-validity'
import {
  completeDeletionRequest,
  erase,
  findPersonByEmail,
  previewErasure,
  recordDeletionRequest,
  sweepAfterErasure,
  type OrgFate,
} from '../packages/services/src/biz/identity/erasure.service'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const valueOf = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const execute = flag('--execute')
const showEmails = flag('--show-emails')
const leaveBilled = flag('--leave-billed')
const settleArg = valueOf('--settle-seconds')
const settleMs = settleArg === undefined ? SESSION_VALIDITY_TTL_MS + 5_000 : Number(settleArg) * 1000
const email = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--settle-seconds')

function mask(address: string): string {
  if (showEmails) return address
  const [local, domain] = address.split('@')
  return `${local.slice(0, 2)}${'*'.repeat(Math.max(1, local.length - 2))}@${domain ?? ''}`
}
const day = (d?: Date) => (d ? new Date(d).toISOString().slice(0, 10) : '-')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Where we are writing, without the credentials. */
function describeUri(uri: string): string {
  try {
    const u = new URL(uri)
    return `${u.protocol}//${u.host}${u.pathname}`
  } catch {
    return '(unparseable MONGODB_URI)'
  }
}

function describeFate(fate: OrgFate, contents?: { memberships: number; timeEntries: number; projects: number; tickets: number; invites: number }): string {
  switch (fate.kind) {
    case 'unchanged':
      return 'the org goes on as it is'
    case 'successor':
      return `${mask(fate.successor.email)} (${fate.successor.role}) becomes its admin`
    case 'deleted':
      return contents
        ? `nobody active is left: the org is deleted with ${plural(contents.memberships, 'membership')}, ` +
            `${plural(contents.timeEntries, 'time entry', 'time entries')}, ${plural(contents.projects, 'project')}, ` +
            `${plural(contents.tickets, 'ticket')} and ${plural(contents.invites, 'invitation')}`
        : 'nobody active is left: the org is deleted'
    case 'billed':
      return 'nobody active is left, but Stripe still bills the org: it stays, without an active member'
  }
}

async function main() {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new Error('MONGODB_URI is required (there is no default).')
  if (!email || !email.includes('@')) throw new Error('usage: bun run scripts/erase-person.ts <email> [--execute] [--show-emails] [--leave-billed]')
  if (!Number.isFinite(settleMs) || settleMs < 0) throw new Error('--settle-seconds takes a number of seconds')

  console.log(`Database: ${describeUri(uri)}`)
  // A dry run must not write, and Mongoose does by default: on connect it creates every compiled
  // model's collection and builds its indexes. Leave that to the deployed app.
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false })

  const target = await findPersonByEmail(email)
  console.log(`Address:  ${mask(target.address)}`)
  console.log(execute ? 'EXECUTE: erasing.' : 'DRY RUN: nothing is written. Run again with --execute to erase.')
  console.log('')

  const preview = await previewErasure(target)
  if (!preview.people.length && !preview.memberships.length) {
    console.log('No account, membership or sign-up carries this address.')
  }
  for (const { person, signsInWith } of preview.people) {
    console.log(`Account: created ${day(person.createdAt)}, signs in with ${signsInWith.join(', ') || 'nothing (no password, no provider)'}`)
  }
  if (preview.memberships.length) console.log(`Memberships: ${preview.memberships.length}`)
  for (const m of preview.memberships) {
    const where = m.org ? `${m.org.name} (${m.org.slug})` : `an org that no longer exists (${m.membership.orgId})`
    const state = [
      m.membership.role,
      m.membership.isActive ? 'active' : 'inactive',
      ...(m.membership.identityId ? [] : ['no account of its own']),
      plural(m.timeEntries, 'time entry', 'time entries'),
    ].join(', ')
    console.log(`  ${where}: ${state}`)
    console.log(`      -> ${describeFate(m.fate, m.orgContents)}`)
  }
  console.log(
    `Also erased: ${plural(preview.sessions, 'session')}, ${plural(preview.passwordLinks, 'password link')}, ` +
      `${plural(preview.emails, 'email')} sent to the address, ${plural(preview.invitations, 'invitation')} addressed to it`,
  )
  if (target.others.length) {
    console.log(
      `Not erased: ${plural(target.others.length, 'membership')} of another account ${target.others.length === 1 ? 'carries' : 'carry'} this address:`,
    )
    for (const other of target.others) {
      const [org, account] = await Promise.all([
        Org.findById(other.orgId, { slug: 1 }).lean().exec(),
        Identity.findById(other.identityId, { email: 1 }).lean().exec(),
      ])
      console.log(
        `  ${org?.slug ?? `org ${other.orgId}`}: the account that signs in as ${account ? mask(account.email) : `${other.identityId} (gone)`}. ` +
          'Ask whether it is theirs too; if so, erase it by that address.',
      )
    }
  }

  const billed = preview.memberships.filter((m) => m.fate.kind === 'billed')
  if (!execute) return
  if (billed.length && !leaveBilled) {
    throw new Error(
      `refusing: Stripe still bills ${billed.map((m) => m.org?.slug ?? String(m.membership.orgId)).join(', ')}, ` +
        'which would be left without an active member. Cancel its subscription in Stripe first, or pass --leave-billed.',
    )
  }

  // Before anything goes: from here on the API finishes this erasure if the run is cut short.
  const code = await recordDeletionRequest({ channel: 'email' }, target)
  const erased = await erase(target)
  console.log('')
  console.log(
    `Erased: ${plural(erased.memberships, 'membership')}, ${plural(erased.timeEntries, 'time entry', 'time entries')}; ` +
      `${plural(erased.adminsMade, 'admin')} made, ${plural(erased.orgsDeleted, 'org')} deleted`,
  )
  for (const orgId of erased.billedOrgsLeft) {
    console.log(`Left without an active member while Stripe still bills it: org ${orgId}. Cancel it in Stripe, then delete the org.`)
  }

  if (erased.found) {
    // The API still honours a session it checked in the last 30 s: what one could write meanwhile goes now.
    console.log(`Waiting ${Math.round(settleMs / 1000)} s for the API's session cache, then sweeping again...`)
    await Bun.sleep(settleMs)
    const late = await sweepAfterErasure(erased.erased)
    console.log(
      `Swept again: ${plural(late.timeEntries, 'time entry', 'time entries')}, ${plural(late.sessions, 'session')}, ` +
        `${plural(late.orgRecords, 'record')} of deleted orgs`,
    )
    await completeDeletionRequest(code, erased)
  }

  console.log('')
  console.log(`Confirmation code: ${code} (${erased.found ? 'completed' : 'no account found'})`)
  console.log(`Send it back to the person: ${config.email.appUrl}/deletion-status?id=${code}`)
}

main()
  .catch((err) => {
    console.error(`erase-person: ${err?.message ?? err}`)
    process.exitCode = 1
  })
  .finally(() => mongoose.disconnect())
