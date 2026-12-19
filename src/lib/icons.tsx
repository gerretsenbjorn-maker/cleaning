import {
  Armchair,
  Bath,
  Bed,
  BookOpen,
  Broom,
  Car,
  CookingPot,
  Dog,
  DoorOpen,
  Droplets,
  Fan,
  Flower2,
  Globe,
  Lamp,
  LampDesk,
  Laptop,
  Layers,
  Leaf,
  Lightbulb,
  Microwave,
  MirrorRectangular,
  Mop,
  Package,
  Recycle,
  Refrigerator,
  RobotVacuum,
  Shirt,
  ShowerHead,
  Snowflake,
  Sofa,
  Sparkles,
  Speaker,
  SprayCan,
  StairsArrowUpRight,
  ToggleRight,
  Toilet,
  Trash2,
  Tv,
  Utensils,
  WashingMachine,
  AppWindow,
  Wind,
  type LucideIcon,
} from 'lucide-react'

export interface IconDef {
  key: string
  label: string
  Icon: LucideIcon
  /** words that suggest this icon; earlier icons win ties */
  words: string[]
}

export const ICONS: IconDef[] = [
  { key: 'toilet', label: 'Toilet', Icon: Toilet, words: ['toilet', 'wc', 'loo'] },
  { key: 'mirror', label: 'Mirror', Icon: MirrorRectangular, words: ['mirror'] },
  { key: 'sink', label: 'Sink', Icon: Droplets, words: ['toilet sink', 'sink', 'tap', 'faucet', 'basin'] },
  { key: 'shower', label: 'Shower', Icon: ShowerHead, words: ['shower'] },
  { key: 'bath', label: 'Bathroom', Icon: Bath, words: ['bath', 'bathtub', 'tiles', 'ceramic wall', 'bathroom wall'] },
  { key: 'fridge', label: 'Fridge', Icon: Refrigerator, words: ['fridge', 'refrigerator'] },
  { key: 'freezer', label: 'Freezer', Icon: Snowflake, words: ['freezer', 'defrost'] },
  { key: 'fan', label: 'Hood', Icon: Fan, words: ['hood', 'extractor', 'fan', 'vent'] },
  { key: 'oven', label: 'Oven', Icon: CookingPot, words: ['oven', 'stove', 'hob', 'cooktop', 'pan', 'pot'] },
  { key: 'microwave', label: 'Microwave', Icon: Microwave, words: ['microwave'] },
  { key: 'dishes', label: 'Dishes', Icon: Utensils, words: ['dish', 'dishes', 'dishwasher', 'cutlery', 'kitchen counter', 'counter'] },
  { key: 'cabinet', label: 'Cabinet', Icon: Package, words: ['cabinet', 'cupboard', 'drawer', 'pantry'] },
  { key: 'shelf', label: 'Shelves', Icon: BookOpen, words: ['shelf', 'shelves', 'bookcase', 'books'] },
  { key: 'window', label: 'Window', Icon: AppWindow, words: ['window', 'sill', 'glass', 'blinds', 'curtain'] },
  { key: 'vacuum', label: 'Vacuum', Icon: RobotVacuum, words: ['vacuum', 'hoover'] },
  { key: 'mop', label: 'Mop', Icon: Mop, words: ['mop', 'wash floor', 'floors', 'floor'] },
  { key: 'stairs', label: 'Stairs', Icon: StairsArrowUpRight, words: ['stairs', 'stair', 'staircase', 'steps'] },
  { key: 'broom', label: 'Sweep', Icon: Broom, words: ['sweep', 'broom', 'porch', 'terrace', 'balcony'] },
  { key: 'switch', label: 'Switches', Icon: ToggleRight, words: ['switch', 'switches', 'socket', 'handles', 'door handle'] },
  { key: 'lamp', label: 'Lamp', Icon: Lamp, words: ['lamp', 'light fixture', 'fixtures', 'chandelier', 'lights'] },
  { key: 'bulb', label: 'Light', Icon: Lightbulb, words: ['bulb', 'light'] },
  { key: 'speaker', label: 'Electronics', Icon: Speaker, words: ['stereo', 'speaker', 'electronic', 'electronics', 'hifi'] },
  { key: 'tv', label: 'TV', Icon: Tv, words: ['tv', 'television', 'screen'] },
  { key: 'laptop', label: 'Computer', Icon: Laptop, words: ['computer', 'laptop', 'keyboard', 'monitor'] },
  { key: 'globe', label: 'Globe', Icon: Globe, words: ['globe'] },
  { key: 'desk', label: 'Desk', Icon: LampDesk, words: ['desk', 'office'] },
  { key: 'bed', label: 'Bed', Icon: Bed, words: ['bed', 'bedside', 'sheets', 'mattress', 'pillow', 'nightstand'] },
  { key: 'sofa', label: 'Sofa', Icon: Sofa, words: ['sofa', 'couch', 'living room', 'cushion'] },
  { key: 'chair', label: 'Furniture', Icon: Armchair, words: ['furniture', 'chair', 'table', 'dresser'] },
  { key: 'laundry', label: 'Laundry', Icon: WashingMachine, words: ['laundry', 'washing machine', 'dryer', 'washer'] },
  { key: 'clothes', label: 'Clothes', Icon: Shirt, words: ['clothes', 'iron', 'ironing', 'wardrobe', 'closet'] },
  { key: 'trash', label: 'Bin', Icon: Trash2, words: ['bin', 'trash', 'garbage', 'rubbish', 'waste'] },
  { key: 'recycle', label: 'Recycling', Icon: Recycle, words: ['recycle', 'recycling', 'paper', 'glass bin', 'plastic'] },
  { key: 'door', label: 'Door', Icon: DoorOpen, words: ['door', 'doors', 'entrance', 'hall', 'hallway'] },
  { key: 'air', label: 'Air', Icon: Wind, words: ['air', 'dust', 'radiator', 'filter', 'ventilation'] },
  { key: 'plant', label: 'Plants', Icon: Flower2, words: ['plant', 'plants', 'flowers', 'water plants'] },
  { key: 'garden', label: 'Garden', Icon: Leaf, words: ['garden', 'leaves', 'weeds', 'lawn', 'grass'] },
  { key: 'pet', label: 'Pet', Icon: Dog, words: ['dog', 'cat', 'pet', 'litter'] },
  { key: 'car', label: 'Car', Icon: Car, words: ['car'] },
  { key: 'linen', label: 'Linen', Icon: Layers, words: ['towels', 'linen', 'rugs', 'rug', 'carpet', 'mat'] },
  { key: 'spray', label: 'Spray', Icon: SprayCan, words: ['spray', 'disinfect', 'descale', 'limescale'] },
  { key: 'sparkles', label: 'General', Icon: Sparkles, words: ['clean', 'tidy', 'polish'] },
]

const BY_KEY = new Map(ICONS.map((i) => [i.key, i]))

export function iconFor(key: string): LucideIcon {
  return BY_KEY.get(key)?.Icon ?? Sparkles
}

/** Picks an icon from the task name without any external service. */
export function suggestIcon(name: string): string {
  const text = ` ${name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ')} `
  let best: { key: string; score: number; index: number } | null = null
  ICONS.forEach((def, index) => {
    for (const w of def.words) {
      const pos = text.indexOf(` ${w}`)
      if (pos === -1) continue
      // Longer phrases are more specific; "dust" alone is weak.
      let score = w.length + (w.includes(' ') ? 10 : 0)
      if (def.key === 'sparkles' || def.key === 'air') score -= 4
      if (!best || score > best.score || (score === best.score && index < best.index)) {
        best = { key: def.key, score, index }
      }
    }
  })
  return (best as { key: string } | null)?.key ?? 'sparkles'
}
