import { describe, expect, it } from 'bun:test';
import {
  badgeScore,
  earnedAwardBadges,
  sortAwardBadges,
  type BadgeFacts
} from './awardBadges';

const facts = (over: Partial<BadgeFacts>): BadgeFacts => ({
  projects: 1,
  hours: 0,
  standouts: 0,
  bestStreak: 0,
  aiProjects: 0,
  ...over
});

describe('award badges', () => {
  it('needs an approved project, whatever the streak', () => {
    expect(earnedAwardBadges(facts({ projects: 0, bestStreak: 30 }))).toEqual([]);
    expect(earnedAwardBadges(facts({}))).toEqual(['flake']);
  });

  it('adds up hours, projects, standouts and the best streak', () => {
    expect(badgeScore({ projects: 2, hours: 12.5, standouts: 1, bestStreak: 4 })).toBe(46.5);
    expect(badgeScore(facts({ bestStreak: 90 }))).toBe(35);
  });

  it('gives a badge exactly at its points', () => {
    expect(earnedAwardBadges(facts({ hours: 14.9 }))).toEqual(['flake']);
    expect(earnedAwardBadges(facts({ hours: 15 }))).toEqual(['flake', 'attache']);
    expect(earnedAwardBadges(facts({ hours: 75 }))).toHaveLength(4);
  });

  it('keeps the top badge for makers with a standout project', () => {
    expect(earnedAwardBadges(facts({ hours: 500 }))).not.toContain('ambassador');
    expect(earnedAwardBadges(facts({ hours: 125, standouts: 1 }))).toContain('ambassador');
  });

  it('gives Claude from the first approved AI project', () => {
    expect(earnedAwardBadges(facts({ aiProjects: 0 }))).not.toContain('claude');
    expect(earnedAwardBadges(facts({ aiProjects: 1 }))).toEqual(['flake', 'claude']);
  });

  it('keeps Claude out of the ladder', () => {
    const plain = facts({ hours: 75 });
    const labelled = { ...plain, aiProjects: 3 };
    expect(badgeScore(labelled)).toBe(badgeScore(plain));
    expect(earnedAwardBadges(labelled)).toEqual([...earnedAwardBadges(plain), 'claude']);
    expect(sortAwardBadges(['claude', 'flake', 'consul'])).toEqual(['consul', 'flake', 'claude']);
  });
});
