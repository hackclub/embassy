export type ShopRecord = {
  name: string;
  category: string;
  credits: number;
  image: string | null;
  imageAlt: string;
  imageWidth: number;
  imageHeight: number;
  stock: number | null;
};

export const SHOP_ITEMS: ShopRecord[] = [
  {
    name: "Hack Club Passport",
    category: "Passport",
    credits: 50,
    image: "/stuff/passport.png",
    imageAlt: "A Hack Club Passport",
    imageWidth: 550,
    imageHeight: 590,
    stock: null,
  },
  {
    name: "Hack Club ID Card",
    category: "ID",
    credits: 30,
    image: "/stuff/boarding_pass.png",
    imageAlt: "A Hack Club ID Card",
    imageWidth: 610,
    imageHeight: 860,
    stock: null,
  },
  {
    name: "Lanyard",
    category: "Accessory",
    credits: 15,
    image: null,
    imageAlt: "",
    imageWidth: 0,
    imageHeight: 0,
    stock: null,
  },
  {
    name: "Sticker Pack",
    category: "Swag",
    credits: 10,
    image: null,
    imageAlt: "",
    imageWidth: 0,
    imageHeight: 0,
    stock: null,
  },
  {
    name: "Enamel Pin",
    category: "Swag",
    credits: 20,
    image: null,
    imageAlt: "",
    imageWidth: 0,
    imageHeight: 0,
    stock: null,
  },
  {
    name: "Soldering Iron",
    category: "Tech",
    credits: 120,
    image: null,
    imageAlt: "",
    imageWidth: 0,
    imageHeight: 0,
    stock: null,
  },
];

export const SHOP_CATEGORIES = [...new Set(SHOP_ITEMS.map((i) => i.category))];

export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}
