// Three tag exports as companies really have them: other languages, separators, units and naming habits. Invented plants.
// own: what the plant calls itself, in the language of its list.
import bakery from "../../../config/samples/bakery_tags.csv?raw";
import dairy from "../../../config/samples/laiterie_points.csv?raw";
import stamping from "../../../config/samples/stanzerei_variablen.csv?raw";

export interface Sample { file: string; name: string; own: string; note: string; sector: string; product: string; margin: number; text: string }
export const SAMPLES: Sample[] = [
  { file: "bakery_tags.csv", name: "Bakery", own: "Bakery", note: "English, °F and psi", sector: "Food", product: "bag", margin: 3, text: bakery },
  { file: "stanzerei_variablen.csv", name: "Press shop", own: "Stanzerei", note: "German, decimal commas", sector: "Car parts", product: "part", margin: 9, text: stamping },
  { file: "laiterie_points.csv", name: "Dairy", own: "Laiterie", note: "French, ISA letters", sector: "Food and drink", product: "crate", margin: 5, text: dairy },
];
