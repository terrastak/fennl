import { describe, expect, it } from "vitest";
import { eachOwnRecipe, oneRecipe, photoGroups } from "./photoGroups";

describe("photoGroups", () => {
  it("numbers from 0, keeps each photo once, and puts the groups in order", () => {
    expect(
      photoGroups(
        {
          recipes: [{ photos: [3] }, { photos: [2, 1] }, { photos: [1, 4] }],
          sure: true,
        },
        4,
      ),
    ).toEqual({ groups: [[0, 1], [2], [3]], sure: true });
  });

  it("gives a photo left out a recipe of its own, and drops numbers out of range", () => {
    expect(photoGroups({ recipes: [{ photos: [1, 9, 0] }], sure: false }, 3)).toEqual({
      groups: [[0], [1], [2]],
      sure: false,
    });
  });

  it("splits a group with more photos than one recipe takes", () => {
    const photos = Array.from({ length: 12 }, (_, i) => i + 1);
    const answer = photoGroups({ recipes: [{ photos }], sure: true }, 12);
    expect(answer?.groups.map((g) => g.length)).toEqual([10, 2]);
  });

  it("is no answer without a list and a yes or no", () => {
    expect(photoGroups({ recipes: [] }, 2)).toBeNull();
    expect(photoGroups(null, 2)).toBeNull();
  });

  it("offers one recipe, or each photo its own", () => {
    expect(oneRecipe(3)).toEqual([[0, 1, 2]]);
    expect(eachOwnRecipe(2)).toEqual([[0], [1]]);
  });
});
