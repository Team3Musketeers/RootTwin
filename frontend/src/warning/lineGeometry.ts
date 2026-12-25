// Dimensions in metres. Source links and modeling limits are in docs/FACTORY.md.
export const roller = { diameter: .05, pitch: .09, width: .84, top: .9 };
export const pallet = { width: 1.2, depth: .8, height: .144 };
export const guard = { pitchX: .02, pitchY: .1, height: 2.2 };
export const X = [-20,-12,-4,4,12,20];
export const lanes = X.slice(0,-1).map((x,i) => {
  const start = x + [1.25,1.24,1,1.29,-1.3][i];
  const end = X[i+1] - [1.24,1,1.29,1.3,1.95][i];
  const count = Math.floor((end-start-roller.diameter)/roller.pitch)+1;
  const first = (start+end-(count-1)*roller.pitch)/2;
  return {start,end,centres:Array.from({length:count},(_,j)=>first+j*roller.pitch)};
});
export const cutters = { diameter: .07, inserts: 6, rpm: 826, width: .483, depth: .178, height: .051 };
