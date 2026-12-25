import { expect, it } from "vitest";
import records from "./milling.json";
import { lanes, roller, cutters, pallet, guard } from "./lineGeometry";

it("fits the specified roller pitch, surface and clearances between machines",()=>{
  expect(roller).toEqual({diameter:.05,width:.84,pitch:.09,top:.9});
  expect(lanes).toHaveLength(5);
  for(const {start,end,centres} of lanes){
    expect(centres[0]-roller.diameter/2).toBeGreaterThanOrEqual(start-1e-6);
    expect(centres.at(-1)!+roller.diameter/2).toBeLessThanOrEqual(end+1e-6);
    centres.slice(1).forEach((x,i)=>expect(x-centres[i]).toBeCloseTo(roller.pitch,8));
    expect(end-start).toBeGreaterThan(5*.64);
  }
  expect(pallet).toEqual({width:1.2,depth:.8,height:.144});
  expect(guard.pitchX*5).toEqual(guard.pitchY);
  expect(cutters.inserts).toBe(6);
});

it("retains complete runs for two matched machining conditions, including missing VB",()=>{
  expect(records).toHaveLength(23);
  for(const id of [1,5]){
    const rows=records.filter(r=>r.case===id);
    expect(rows).toHaveLength(id===1?17:6);
    rows.forEach((r,i)=>{
      expect(r.run).toBe(i+1);
      expect(r.material).toBe(id===5?2:1);
      expect(r.depth).toBe(1.5);
      expect(r.feed).toBe(.5);
      expect(r.peaks).toHaveLength(4);
      for(const signal of r.peaks){
        expect(signal).toHaveLength(360);
        expect(signal.every(n=>Number.isFinite(n)&&n>=0)).toBe(true);
      }
    });
  }
  expect(records.filter(r=>r.wear==null).map(r=>r.run)).toEqual([2,3,5,16]);
  expect(records.at(-1)!.wear).toBe(.74);
  expect(Math.max(...records.at(-1)!.peaks[0])).toBe(6.96777);
});
