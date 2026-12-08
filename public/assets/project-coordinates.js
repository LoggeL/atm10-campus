// Local room bounds plus project placement are authoritative. R2 plans omitted
// the derived worldBounds for enlarged/new rooms; older cached bounds can be stale.
export const riverRoute=[[16,-8,0],[0,-8,140],[-214,-18,184],[-384,-25,314],[-534,-25,464]];

export function withWorldCoordinates(plan){
 if(!Array.isArray(plan.worldOrigin)||plan.worldOrigin.length!==3||!plan.worldOrigin.every(Number.isSafeInteger)||![0,90,180,270].includes(plan.rotationDegrees)||!Array.isArray(plan.zones))return plan;
 const [a,b,c]=plan.worldOrigin,q=plan.rotationDegrees;
 const point=([x,y,z])=>q===90?[a+z,b+y,c-x]:q===180?[a-x,b+y,c-z]:q===270?[a-z,b+y,c+x]:[a+x,b+y,c+z];
 return {...plan,zones:plan.zones.map(zone=>{
  if(!Array.isArray(zone.bounds)||zone.bounds.length!==2||!zone.bounds.every(v=>Array.isArray(v)&&v.length===3&&v.every(Number.isSafeInteger)))return zone;
  const corners=zone.bounds.map(point);
  const lo=corners[0].map((v,i)=>Math.min(v,corners[1][i]));
  const hi=corners[0].map((v,i)=>Math.max(v,corners[1][i]));
  const placed={...zone,worldBounds:[lo,hi],worldFloors:zone.floors?.map(y=>y+b)};
  if(zone.features)placed.features=zone.features.map(note=>{
    if(zone.id==='E02'&&note.startsWith('240 breite, 128 hohe Ostfassade: Welt X')&&q===90){
      return `Die Ostfassade verläuft von X ${lo[0]} bis ${hi[0]-1} und von Z ${lo[2]} bis ${hi[2]-1}. Ihre obere Kante liegt auf Y ${hi[1]-1}. Das Portal ist 30 Blöcke breit und 48 Blöcke hoch. Der Schwellenblock liegt auf Y ${b-1}, die Laufhöhe auf Y ${b}.`;
    }
    if(zone.id==='E23'&&note.startsWith('Verlauf: Quellausgang (')){
      const marks=riverRoute.map(p=>point(p).join(' / '));
      return `Der Fluss führt von der Quelle (${marks[0]}) unter der Steinbrücke hindurch (${marks[1]}) und weiter über ${marks.slice(2).join(' → ')}. Zwei gefasste Wasserfälle verbinden die Höhen.`;
    }
    return note;
  });
  return placed;
 })};
}
