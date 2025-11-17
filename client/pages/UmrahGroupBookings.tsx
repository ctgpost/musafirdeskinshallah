import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import { Navigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  MapPin,
  Users,
  Calendar,
  Printer,
  Download,
  Plus,
  Search,
  Filter,
  Package,
  CheckCircle,
  AlertCircle,
  Plane,
  Phone,
  FileText,
  Percent,
  TrendingUp,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Badge } from "../components/ui/badge";
import { Progress } from "../components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../components/ui/tabs";
import { useToast } from "../hooks/use-toast";
import { apiClient } from "../services/api";
import { exportGroupToPDF, exportDateGroupToPDF } from "../lib/pdf-export";
import { formatCurrency } from "../lib/currency";

interface GroupTicket {
  id: string;
  group_name: string;
  package_type: "with-transport" | "without-transport";
  departure_date: string;
  return_date: string;
  ticket_count: number;
  total_cost: number;
  average_cost_per_ticket: number;
  agent_name: string;
  agent_contact?: string;
  purchase_notes?: string;
  remaining_tickets?: number;
  created_at: string;
}

interface Booking {
  id: string;
  group_ticket_id: string;
  passenger_id: string;
  passenger_type: "with-transport" | "without-transport";
  passenger_name: string;
  passenger_passport: string;
  passenger_phone: string;
  passenger_email?: string;
  assigned_at: string;
}

interface FormData {
  passengerName: string;
  passportNo: string;
  passengerPhone: string;
  passengerEmail: string;
  specialRequests: string;
}

export default function UmrahGroupBookings() {
  const { user, hasPermission } = useAuth();
  const { toast } = useToast();

  const [groupTickets, setGroupTickets] = useState<GroupTicket[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedGroup, setSelectedGroup] = useState<GroupTicket | null>(null);
  const [isBookingDialogOpen, setIsBookingDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [formData, setFormData] = useState<FormData>({
    passengerName: "",
    passportNo: "",
    passengerPhone: "",
    passengerEmail: "",
    specialRequests: "",
  });

  // Load group tickets and bookings
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const groupsResponse = await apiClient.getUmrahGroupTickets();
      const groups = groupsResponse.groups || [];
      setGroupTickets(groups);

      // Get all bookings
      const bookingsResponse = await apiClient.getUmrahGroupTickets();
      // Filter bookings if endpoint supports it
      setBookings([]);
    } catch (error) {
      console.error("Error loading data:", error);
      toast({
        title: "Error",
        description: "Failed to load group tickets and bookings",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedGroup) {
      toast({
        title: "Error",
        description: "No group selected",
        variant: "destructive",
      });
      return;
    }

    if (
      !formData.passengerName.trim() ||
      !formData.passportNo.trim() ||
      !formData.passengerPhone.trim()
    ) {
      toast({
        title: "Validation Error",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await apiClient.assignPassengerToGroup({
        group_ticket_id: selectedGroup.id,
        passenger_id: `passenger_${Date.now()}`,
        passenger_type: selectedGroup.package_type,
      });

      toast({
        title: "Success",
        description: `${formData.passengerName} has been assigned to ${selectedGroup.group_name}`,
      });

      // Reset form
      setFormData({
        passengerName: "",
        passportNo: "",
        passengerPhone: "",
        passengerEmail: "",
        specialRequests: "",
      });

      setIsBookingDialogOpen(false);
      loadData();
    } catch (error) {
      console.error("Booking error:", error);
      toast({
        title: "Error",
        description:
          error instanceof Error ? error.message : "Failed to create booking",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintGroup = (group: GroupTicket) => {
    exportGroupToPDF({
      groupName: group.group_name,
      packageType: group.package_type,
      departureDate: group.departure_date,
      returnDate: group.return_date,
      ticketCount: group.ticket_count,
      totalCost: group.total_cost,
      averageCost: group.average_cost_per_ticket,
      agentName: group.agent_name,
      agentContact: group.agent_contact,
      purchaseNotes: group.purchase_notes,
      passengers: bookings
        .filter((b) => b.group_ticket_id === group.id)
        .map((b) => ({
          name: b.passenger_name,
          passport: b.passenger_passport,
          phone: b.passenger_phone,
          assignedAt: b.assigned_at,
        })),
    });
  };

  const getGroupBookings = (groupId: string) => {
    return bookings.filter((b) => b.group_ticket_id === groupId);
  };

  const getQuotaPercentage = (group: GroupTicket) => {
    if (!group.remaining_tickets) return 0;
    const booked = group.ticket_count - group.remaining_tickets;
    return (booked / group.ticket_count) * 100;
  };

  const filteredGroups = groupTickets.filter(
    (group) =>
      group.group_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      group.agent_name.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  if (!user || !hasPermission("manage_umrah")) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.5 }}
      >
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div className="flex items-center space-x-4 min-w-0 flex-1">
            <div className="p-3 bg-gradient-to-br from-blue-500 to-blue-600 rounded-full">
              <Users className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-3xl font-bold font-heading">
                Umrah Group Bookings
              </h1>
              <p className="text-foreground/70 font-body">
                Manage passenger bookings for Umrah group tickets
              </p>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Quick Stats */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2, duration: 0.5 }}
        className="grid grid-cols-1 lg:grid-cols-4 gap-4"
      >
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-body text-foreground/70">
                  Total Groups
                </p>
                <p className="text-2xl font-heading font-bold">
                  {groupTickets.length}
                </p>
              </div>
              <Package className="h-8 w-8 text-blue-500" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-body text-foreground/70">
                  Total Tickets
                </p>
                <p className="text-2xl font-heading font-bold">
                  {groupTickets.reduce((sum, g) => sum + g.ticket_count, 0)}
                </p>
              </div>
              <Plane className="h-8 w-8 text-green-500" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-body text-foreground/70">
                  Total Bookings
                </p>
                <p className="text-2xl font-heading font-bold">
                  {bookings.length}
                </p>
              </div>
              <CheckCircle className="h-8 w-8 text-purple-500" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-body text-foreground/70">
                  Total Investment
                </p>
                <p className="text-2xl font-heading font-bold">
                  {formatCurrency(
                    groupTickets.reduce((sum, g) => sum + g.total_cost, 0),
                  )}
                </p>
              </div>
              <TrendingUp className="h-8 w-8 text-orange-500" />
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* Search and Filter */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex gap-4">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-3 h-4 w-4 text-foreground/40" />
              <Input
                placeholder="Search group name or agent..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 font-body"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Group Tickets List */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="text-center">
            <div className="w-8 h-8 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto mb-4"></div>
            <p className="text-foreground/70 font-body">
              Loading group tickets...
            </p>
          </div>
        </div>
      ) : filteredGroups.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <AlertCircle className="h-12 w-12 text-foreground/30 mx-auto mb-4" />
            <h3 className="text-lg font-heading font-semibold text-foreground mb-2">
              No Groups Found
            </h3>
            <p className="text-foreground/70 font-body">
              {searchTerm
                ? "Try adjusting your search criteria."
                : "No Umrah group tickets available."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredGroups.map((group) => {
            const groupBookings = getGroupBookings(group.id);
            const quotaPercentage = getQuotaPercentage(group);
            const quotaFull = quotaPercentage === 100;

            return (
              <motion.div
                key={group.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3 }}
              >
                <Card>
                  <CardHeader>
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                      <div className="flex-1">
                        <CardTitle className="flex items-center gap-2">
                          {group.group_name}
                          {quotaFull && (
                            <Badge className="bg-green-500 text-white">
                              Quota Full
                            </Badge>
                          )}
                        </CardTitle>
                        <CardDescription className="mt-2">
                          <div className="flex flex-wrap gap-4 text-sm">
                            <span className="flex items-center gap-1">
                              <Calendar className="h-4 w-4" />
                              {new Date(
                                group.departure_date,
                              ).toLocaleDateString()}{" "}
                              to{" "}
                              {new Date(group.return_date).toLocaleDateString()}
                            </span>
                            <span className="flex items-center gap-1">
                              <Users className="h-4 w-4" />
                              Agent: {group.agent_name}
                            </span>
                            {group.agent_contact && (
                              <span className="flex items-center gap-1">
                                <Phone className="h-4 w-4" />
                                {group.agent_contact}
                              </span>
                            )}
                          </div>
                        </CardDescription>
                      </div>

                      <div className="flex gap-2">
                        {quotaPercentage > 0 && (
                          <>
                            <Button
                              onClick={() => handlePrintGroup(group)}
                              size="sm"
                              variant="outline"
                              className="gap-2"
                            >
                              <Printer className="h-4 w-4" />
                              Print
                            </Button>
                            <Button
                              onClick={() => handlePrintGroup(group)}
                              size="sm"
                              variant="outline"
                              className="gap-2"
                            >
                              <Download className="h-4 w-4" />
                              Export PDF
                            </Button>
                          </>
                        )}
                        {!quotaFull && (
                          <Button
                            onClick={() => {
                              setSelectedGroup(group);
                              setIsBookingDialogOpen(true);
                            }}
                            size="sm"
                            className="gap-2"
                          >
                            <Plus className="h-4 w-4" />
                            Add Booking
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-4">
                    {/* Quota Progress */}
                    <div>
                      <div className="flex justify-between items-center mb-2">
                        <span className="text-sm font-body font-semibold">
                          Booking Progress
                        </span>
                        <span className="text-sm font-body text-foreground/70">
                          {group.ticket_count - (group.remaining_tickets || 0)}{" "}
                          / {group.ticket_count}
                        </span>
                      </div>
                      <Progress value={quotaPercentage} className="h-3" />
                    </div>

                    {/* Financial Info */}
                    <div className="grid grid-cols-3 gap-4 pt-4 border-t">
                      <div>
                        <p className="text-xs font-body text-foreground/70">
                          Total Cost
                        </p>
                        <p className="text-lg font-heading font-bold">
                          {formatCurrency(group.total_cost)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-body text-foreground/70">
                          Cost per Ticket
                        </p>
                        <p className="text-lg font-heading font-bold">
                          {formatCurrency(group.average_cost_per_ticket)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-body text-foreground/70">
                          Available Tickets
                        </p>
                        <p className="text-lg font-heading font-bold text-blue-600">
                          {group.remaining_tickets || 0}
                        </p>
                      </div>
                    </div>

                    {/* Bookings Table */}
                    {groupBookings.length > 0 && (
                      <div className="mt-4 pt-4 border-t">
                        <h4 className="text-sm font-heading font-semibold mb-3">
                          Assigned Passengers ({groupBookings.length})
                        </h4>
                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Passenger Name</TableHead>
                                <TableHead>Passport</TableHead>
                                <TableHead>Phone</TableHead>
                                <TableHead>Assigned Date</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {groupBookings.map((booking) => (
                                <TableRow key={booking.id}>
                                  <TableCell className="font-body">
                                    {booking.passenger_name}
                                  </TableCell>
                                  <TableCell className="font-body">
                                    {booking.passenger_passport}
                                  </TableCell>
                                  <TableCell className="font-body">
                                    {booking.passenger_phone}
                                  </TableCell>
                                  <TableCell className="font-body text-foreground/70">
                                    {new Date(
                                      booking.assigned_at,
                                    ).toLocaleDateString()}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </div>
                    )}

                    {/* Notes */}
                    {group.purchase_notes && (
                      <div className="mt-4 pt-4 border-t">
                        <p className="text-sm font-body font-semibold mb-2 flex items-center gap-2">
                          <FileText className="h-4 w-4" />
                          Notes
                        </p>
                        <p className="text-sm font-body text-foreground/70">
                          {group.purchase_notes}
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Booking Dialog */}
      <Dialog open={isBookingDialogOpen} onOpenChange={setIsBookingDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add Passenger Booking</DialogTitle>
            <DialogDescription>
              {selectedGroup && (
                <>
                  Group: <strong>{selectedGroup.group_name}</strong> | Available
                  Tickets:{" "}
                  <strong>{selectedGroup.remaining_tickets || 0}</strong>
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleBookingSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="font-body font-semibold">
                  Passenger Name *
                </Label>
                <Input
                  value={formData.passengerName}
                  onChange={(e) =>
                    setFormData({ ...formData, passengerName: e.target.value })
                  }
                  placeholder="Full name"
                  className="font-body"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label className="font-body font-semibold">
                  Passport Number *
                </Label>
                <Input
                  value={formData.passportNo}
                  onChange={(e) =>
                    setFormData({ ...formData, passportNo: e.target.value })
                  }
                  placeholder="Passport number"
                  className="font-body"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label className="font-body font-semibold">
                  Phone Number *
                </Label>
                <Input
                  value={formData.passengerPhone}
                  onChange={(e) =>
                    setFormData({ ...formData, passengerPhone: e.target.value })
                  }
                  placeholder="Phone number"
                  className="font-body"
                  required
                />
              </div>

              <div className="space-y-2">
                <Label className="font-body font-semibold">Email Address</Label>
                <Input
                  type="email"
                  value={formData.passengerEmail}
                  onChange={(e) =>
                    setFormData({ ...formData, passengerEmail: e.target.value })
                  }
                  placeholder="Email address"
                  className="font-body"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="font-body font-semibold">
                Special Requests
              </Label>
              <Textarea
                value={formData.specialRequests}
                onChange={(e) =>
                  setFormData({ ...formData, specialRequests: e.target.value })
                }
                placeholder="Any special requirements or notes..."
                className="font-body min-h-[80px]"
              />
            </div>

            <div className="flex gap-3 justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsBookingDialogOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Adding..." : "Add Passenger"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
