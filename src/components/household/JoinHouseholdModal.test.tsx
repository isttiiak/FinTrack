// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import JoinHouseholdModal from './JoinHouseholdModal'

const { join, lookupInvite } = vi.hoisted(() => ({ join: vi.fn(), lookupInvite: vi.fn() }))
vi.mock('@/hooks/useHousehold', () => ({
  lookupInvite,
  useJoinHousehold: () => ({ mutateAsync: join, isPending: false }),
}))

const base = { name: 'Flat 7C', members: [{ id: 'p1', name: 'Rahim' }, { id: 'p2', name: 'Karim' }] }

async function open(result: object) {
  lookupInvite.mockResolvedValue(result)
  const onJoined = vi.fn()
  render(<JoinHouseholdModal initialCode="flat-7c-code" onClose={vi.fn()} onJoined={onJoined} />)
  await screen.findByText('Flat 7C')
  return onJoined
}

describe('JoinHouseholdModal', () => {
  beforeEach(() => {
    join.mockReset().mockResolvedValue('h1')
    lookupInvite.mockReset()
  })

  it('joins only after a name is picked and confirmed', async () => {
    const onJoined = await open(base)
    expect(screen.getByRole('button', { name: 'Choose your name' })).toBeDisabled()
    await userEvent.click(screen.getByRole('radio', { name: /Rahim/ }))
    expect(join).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Join as Rahim' }))
    expect(join).toHaveBeenCalledWith({ code: 'flat-7c-code', memberId: 'p1' })
    expect(onJoined).toHaveBeenCalledWith('h1')
  })

  it('can join as someone new', async () => {
    await open(base)
    await userEvent.click(screen.getByRole('radio', { name: /None of these/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Join as a new member' }))
    expect(join).toHaveBeenCalledWith({ code: 'flat-7c-code', memberId: null })
  })

  it('shows who joined without letting them be picked', async () => {
    await open({ ...base, members: [], joined: [{ name: 'Nadia' }], my_household_id: null })
    expect(screen.getByText('Nadia')).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Join as a new member' })).toBeEnabled()
  })

  it('opens the household for someone who is already in it', async () => {
    const onJoined = await open({ ...base, my_household_id: 'h9' })
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Open household' }))
    expect(join).not.toHaveBeenCalled()
    expect(onJoined).toHaveBeenCalledWith('h9')
  })

  it('shows the free names again when the picked one was just taken', async () => {
    await open(base)
    join.mockRejectedValue(new Error('taken'))
    lookupInvite.mockResolvedValue({ ...base, members: [base.members[1]], joined: [{ name: 'Rahim' }] })
    await userEvent.click(screen.getByRole('radio', { name: /Rahim/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Join as Rahim' }))
    expect(await screen.findByText('Already joined')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choose your name' })).toBeDisabled()
  })
})
