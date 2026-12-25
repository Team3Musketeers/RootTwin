import { expect, it } from "vitest";
import { describe, summary, clock, mid, type Reveal } from "./model";

it("formats elapsed minutes and one-based station IDs",()=>{
  expect(clock(480)).toBe("08:00");
  expect(clock(61)).toBe("01:01");
  expect(mid(0)).toBe("M1");
});
it("keeps simultaneous stops out of the single-stop denominator",()=>{
  expect(summary({rows:[],counts:{hit:1,miss:3,wrong:2,early:2,clear:5,false:1,multiple:1},median:null}))
    .toEqual({hits:1,stops:8,false:1,quiet:6});
});
it("does not claim a lead on late or simultaneous calls",()=>{
  expect(describe({stop:12,minute:14,result:"miss"} as Reveal)).toContain("2 min before the warning");
  expect(describe({stop:12,minute:12,result:"miss"} as Reveal)).toContain("at the warning");
  expect(describe({result:"multiple"} as Reveal)).toContain("separately");
  expect(describe({stop:null,minute:null,result:"clear"} as Reveal)).toContain("No warning");
});
