import { redirect } from "next/navigation";

export default function OrdersPage() {
  redirect("/me/shop?orders=open");
}
