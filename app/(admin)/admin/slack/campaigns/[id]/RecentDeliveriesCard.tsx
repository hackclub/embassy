"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import LocalDate, { numericDateTime } from "@/components/console/local-date";

export type RecentDelivery = {
  id: string;
  status: string;
  errorCode: string | null;
  skipReason: string | null;
  createdAt: string;
  sentAt: string | null;
  name: string;
};

export default function RecentDeliveriesCard({
  recent,
}: {
  recent: RecentDelivery[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent deliveries</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Detail</TableHead>
              <TableHead>When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recent.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground">
                  Nobody queued yet.
                </TableCell>
              </TableRow>
            ) : (
              recent.map((delivery) => (
                <TableRow key={delivery.id}>
                  <TableCell>{delivery.name}</TableCell>
                  <TableCell>
                    <span className="font-mono text-xs">{delivery.status}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {delivery.skipReason || delivery.errorCode || "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    <LocalDate value={delivery.createdAt} options={numericDateTime} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
