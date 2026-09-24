import type { PlayerState } from "./types.ts";

// Clockwise around the table from the local player's lower-right seat.
// Core owns the roster/turn order; this module only rotates its presentation.
const SEATS = [
  [],
  ["top"],
  ["upper-left", "upper-right"],
  ["left", "top", "right"],
  ["left", "upper-left", "upper-right", "right"],
  ["left", "upper-left", "top", "upper-right", "right"],
  ["lower-left", "left", "upper-left", "top", "upper-right", "right"],
  ["lower-left", "left", "upper-left", "top", "upper-right", "right-upper", "right-lower"],
  ["lower-left", "left", "upper-left", "top", "upper-right", "right-upper", "right-lower", "bottom"],
] as const;

type SeatPosition = (typeof SEATS)[number][number];

interface OpponentSeat {
  player: PlayerState;
  themeIndex: number;
  position: SeatPosition;
}

export function opponentSeats(players: readonly PlayerState[], viewerId: string): OpponentSeat[] {
  const selfIndex = players.findIndex((player) => player.id === viewerId);
  const count = players.length - (selfIndex >= 0 ? 1 : 0);
  // Core limits a table to eight players; a non-seated viewer sees all eight.
  const positions = SEATS[count]!;
  const seats: OpponentSeat[] = [];
  for (let offset = 0; offset < count; offset++) {
    const themeIndex = (selfIndex + offset + 1) % players.length;
    seats.push({ player: players[themeIndex]!, themeIndex, position: positions[offset]! });
  }
  return seats;
}
