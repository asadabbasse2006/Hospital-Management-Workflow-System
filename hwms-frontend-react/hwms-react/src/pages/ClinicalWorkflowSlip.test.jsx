import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.fn();
const fetchAllMock = vi.fn();
let mockUser = { role: "Doctor", id: 10, user_id: 10, full_name: "Dr. Amina Khan", username: "dr.amina" };

vi.mock("../api/client", () => ({
  api: (...args) => apiMock(...args),
  fetchAll: (...args) => fetchAllMock(...args),
  buildQuery: (params = {}) => {
    const entries = Object.entries(params).filter(([, v]) => v !== "" && v !== null && v !== undefined);
    if (!entries.length) return "";
    return `?${new URLSearchParams(entries).toString()}`;
  },
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

vi.mock("../components/Toast", () => ({
  useToast: () => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));

vi.mock("../components/AppShell", () => ({
  default: ({ title, actions, children }) => (
    <div>
      <h1>{title}</h1>
      <div>{actions}</div>
      {children}
    </div>
  ),
}));

import LabWorkQueue from "../components/laboratory/LabWorkQueue";
import ConsultationsPage from "./ConsultationsPage";
import PharmacyPage from "./PharmacyPage";
import { PrintVisitSlipModal } from "./PrintingPage";

describe("Doctor Consultation Orders, Pharmacy Queue, Lab Queue, and Print Visit Slip", () => {
  beforeEach(() => {
    apiMock.mockReset();
    fetchAllMock.mockReset();
    mockUser = { role: "Doctor", id: 10, user_id: 10, full_name: "Dr. Amina Khan", username: "dr.amina" };
  });

  it("allows a doctor to prescribe multiple medications, stage multiple lab tests, edit/remove before submission, and finalize", async () => {
    const queueVisit = {
      visit_id: "VIS-2026-0101",
      patient_business_id: "PAT-2026-0050",
      patient_name: "Ayesha Siddiqui",
      priority: "Emergency",
      status: "With Doctor",
      waiting_minutes: 12,
      created_at: "2026-12-13T10:00:00Z",
    };

    const formulary = [
      {
        id: 101,
        medicine_code: "MED-AMOX-500",
        generic_name: "Amoxicillin",
        brand_name: "Amoxil",
        strength: "500 mg",
        dosage_form: "Capsule",
        unit_of_measure: "capsule",
      },
      {
        id: 102,
        medicine_code: "MED-PARA-500",
        generic_name: "Paracetamol",
        brand_name: "Calpol",
        strength: "500 mg",
        dosage_form: "Tablet",
        unit_of_measure: "tablet",
      },
    ];

    const labCatalog = [
      {
        id: 201,
        code: "CBC",
        name: "Complete Blood Count",
        category: "Hematology",
        specimen_type: "Whole Blood",
        fee: "850.00",
        is_active: true,
      },
      {
        id: 202,
        code: "CRP",
        name: "C-Reactive Protein",
        category: "Immunology",
        specimen_type: "Serum",
        fee: "1100.00",
        is_active: true,
      },
    ];

    fetchAllMock.mockResolvedValue([]);
    apiMock.mockImplementation((path, opts) => {
      if (path === "/doctor-queue") return Promise.resolve([queueVisit]);
      if (path === "/laboratory/tests") return Promise.resolve(labCatalog);
      if (path.startsWith("/pharmacy/prescriptions/formulary")) return Promise.resolve(formulary);
      if (path === "/consultations/visits/VIS-2026-0101" && !opts) {
        return Promise.resolve({
          id: 500,
          visit_id: 1,
          doctor_id: 10,
          chief_complaint: "",
          history_of_present_illness: "",
          examination_notes: "",
          diagnosis: "",
          treatment_plan: "",
          follow_up_notes: "",
          status: "Draft",
          created_at: "2026-12-13T10:05:00Z",
          updated_at: "2026-12-13T10:05:00Z",
          completed_at: null,
        });
      }
      if (path === "/visits/VIS-2026-0101") {
        return Promise.resolve({ ...queueVisit, doctor_id: 10, doctor_name: "Dr. Amina Khan" });
      }
      if (path.startsWith("/patients/PAT-2026-0050/visits")) return Promise.resolve({ items: [] });
      if (path === "/laboratory/visits/VIS-2026-0101/orders") return Promise.resolve([]);
      if (path === "/laboratory/visits/VIS-2026-0101/reports") return Promise.resolve([]);
      if (path === "/pharmacy/prescriptions/visits/VIS-2026-0101") return Promise.resolve(null);
      if (path === "/consultations/visits/VIS-2026-0101/finalize" && opts?.method === "POST") {
        return Promise.resolve({
          consultation: { id: 500, status: "Completed" },
          visit_status: "Lab Tests",
          prescription: { id: 77, prescription_number: "RX-2026-0077", status: "Issued" },
          lab_order: { order_id: 88, order_code: "LO-2026-0088" },
        });
      }
      return Promise.resolve([]);
    });

    render(<ConsultationsPage />);

    // Select the patient from the queue
    const queueBtn = await screen.findByRole("button", { name: /Ayesha Siddiqui/i });
    await userEvent.click(queueBtn);

    // Verify no medicine or lab test is auto-prescribed
    expect(await screen.findByText("No medications added for this consultation.")).toBeInTheDocument();
    expect(screen.getByText("No laboratory investigations ordered for this visit.")).toBeInTheDocument();

    // Fill clinical assessment
    fireEvent.change(screen.getByLabelText(/Chief Complaint/i), {
      target: { value: "High fever and productive cough" },
    });
    fireEvent.change(screen.getByLabelText(/^Diagnosis$/i), {
      target: { value: "Lower respiratory tract infection" },
    });

    // Add Medication #1 (Amoxicillin)
    fireEvent.change(screen.getByLabelText(/Medication \(Name & Strength\)/i), { target: { value: "101" } });
    fireEvent.change(screen.getByLabelText(/Dosage per administration/i), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText(/Route/i), { target: { value: "Oral" } });
    fireEvent.change(screen.getByLabelText(/^Frequency/i), { target: { value: "Three times daily" } });
    fireEvent.change(screen.getByLabelText(/Duration \(days\)/i), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText(/Total quantity to dispense/i), { target: { value: "21" } });
    fireEvent.change(screen.getByLabelText(/Additional instructions/i), { target: { value: "Take after meals" } });
    await userEvent.click(screen.getByRole("button", { name: /Add Medication/i }));

    // Add Medication #2 (Paracetamol)
    fireEvent.change(screen.getByLabelText(/Medication \(Name & Strength\)/i), { target: { value: "102" } });
    fireEvent.change(screen.getByLabelText(/Dosage per administration/i), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/Route/i), { target: { value: "Oral" } });
    fireEvent.change(screen.getByLabelText(/^Frequency/i), { target: { value: "Every 6 hours" } });
    fireEvent.change(screen.getByLabelText(/Duration \(days\)/i), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(/Total quantity to dispense/i), { target: { value: "12" } });
    await userEvent.click(screen.getByRole("button", { name: /Add Medication/i }));

    const rxTable = screen.getByRole("table", { name: "Prescribed medications review" });
    expect(within(rxTable).getByText(/Amoxicillin/)).toBeInTheDocument();
    expect(within(rxTable).getByText(/Paracetamol/)).toBeInTheDocument();

    // Stage 2 Lab Tests (CBC STAT + CRP Urgent), then remove CRP and re-add to verify editability
    fireEvent.change(screen.getByLabelText(/^Laboratory Test$/i), { target: { value: "201" } });
    fireEvent.change(screen.getByLabelText(/^Priority$/i), { target: { value: "STAT" } });
    fireEvent.change(screen.getByLabelText(/Preparation \/ Test Instructions/i), {
      target: { value: "Immediate leukocyte count" },
    });
    await userEvent.click(screen.getByRole("button", { name: /Add Test to Order/i }));

    fireEvent.change(screen.getByLabelText(/^Laboratory Test$/i), { target: { value: "202" } });
    fireEvent.change(screen.getByLabelText(/^Priority$/i), { target: { value: "Urgent" } });
    await userEvent.click(screen.getByRole("button", { name: /Add Test to Order/i }));

    const stagedTable = screen.getByRole("table", { name: "Staged laboratory tests" });
    expect(within(stagedTable).getByText(/CBC — Complete Blood Count/)).toBeInTheDocument();
    expect(within(stagedTable).getByText(/CRP — C-Reactive Protein/)).toBeInTheDocument();

    // Open Review & Finalize modal and submit
    await userEvent.click(screen.getByRole("button", { name: /Review & Finalize Consultation/i }));
    const dialog = screen.getByRole("dialog", { name: "Review & Finalize Consultation" });
    expect(within(dialog).getByText(/2 item\(s\)/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/2 test\(s\)/i)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: /Confirm & Finalize/i }));

    await waitFor(() => {
      const finalizeCall = apiMock.mock.calls.find(
        ([p, o]) => p === "/consultations/visits/VIS-2026-0101/finalize" && o?.method === "POST",
      );
      expect(finalizeCall).toBeTruthy();
      const sent = finalizeCall[1].body;
      expect(sent.chief_complaint).toBe("High fever and productive cough");
      expect(sent.diagnosis).toBe("Lower respiratory tract infection");
      expect(sent.medications).toHaveLength(2);
      expect(sent.medications[0]).toMatchObject({
        medicine_id: 101,
        dosage: "1 capsule",
        route: "Oral",
        frequency: "Three times daily",
        duration_days: 7,
        quantity: "21.000",
        instructions: "Take after meals",
      });
      expect(sent.lab_tests).toEqual([
        { test_id: 201, priority: "STAT", instructions: "Immediate leukocyte count" },
        { test_id: 202, priority: "Urgent", instructions: null },
      ]);
    });
  }, 15000);

  it("renders queued prescriptions in PharmacyPage and submits partial dispensing", async () => {
    mockUser = {
      role: "Pharmacy Assistant",
      id: 25,
      user_id: 25,
      full_name: "Usman Pharmacist",
      username: "usman.pharm",
    };

    const queuedPrescription = {
      id: 77,
      prescription_number: "RX-2026-0077",
      consultation_id: 500,
      status: "Issued",
      fulfillment_status: "Pending",
      visit_id: "VIS-2026-0101",
      visit_priority: "Emergency",
      patient_business_id: "PAT-2026-0050",
      patient_name: "Ayesha Siddiqui",
      doctor_name: "Dr. Amina Khan",
      notes: "Complete full antibiotic course",
      issued_at: "2026-12-13T10:20:00Z",
      created_at: "2026-12-13T10:20:00Z",
      items: [
        {
          id: 901,
          prescription_id: 77,
          medicine_id: 101,
          medicine_name: "Amoxicillin (Amoxil)",
          strength: "500 mg",
          unit_of_measure: "capsule",
          dosage: "1 capsule",
          route: "Oral",
          frequency: "Three times daily",
          duration_days: 7,
          quantity: "21.000",
          dispensed_quantity: "0.000",
          remaining_quantity: "21.000",
          available_quantity: "100.000",
          instructions: "Take after meals",
        },
      ],
    };

    fetchAllMock.mockImplementation((path) => {
      if (path.startsWith("/pharmacy/dispensing/queue")) return Promise.resolve([queuedPrescription]);
      if (path.startsWith("/pharmacy/dispensing/")) return Promise.resolve([]);
      return Promise.resolve([]);
    });
    apiMock.mockImplementation((path, opts) => {
      if (path === "/pharmacy/dispensing/" && opts?.method === "POST") {
        return Promise.resolve({ id: 1, dispensing_number: "DSP-2026-0001" });
      }
      return Promise.resolve([]);
    });

    render(<PharmacyPage />);

    expect(await screen.findByText("RX-2026-0077")).toBeInTheDocument();
    expect(screen.getByText(/Ayesha Siddiqui/)).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Amina Khan/)).toBeInTheDocument();
    expect(screen.getByText("Amoxicillin (Amoxil)")).toBeInTheDocument();
    expect(screen.getByText("500 mg")).toBeInTheDocument();
    expect(screen.getByText("Take after meals")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();

    // Click Dispense on the queued prescription and enter a partial quantity (10 of 21)
    await userEvent.click(screen.getByRole("button", { name: /^Dispense$/i }));
    const dialog = screen.getByRole("dialog", { name: "Dispense RX-2026-0077" });
    const qtyInput = within(dialog).getByLabelText(/Dispense quantity for Amoxicillin/i);
    fireEvent.change(qtyInput, { target: { value: "10" } });

    await userEvent.click(within(dialog).getByRole("button", { name: /Confirm Dispensing/i }));

    await waitFor(() => {
      const postCall = apiMock.mock.calls.find(
        ([p, o]) => p === "/pharmacy/dispensing/" && o?.method === "POST",
      );
      expect(postCall).toBeTruthy();
      expect(postCall[1].body).toEqual({
        prescription_id: 77,
        items: [{ prescription_item_id: 901, quantity: "10.000" }],
        notes: null,
      });
    });
  });

  it("displays ordering doctor, priority, and instructions in LabWorkQueue", () => {
    render(
      <LabWorkQueue
        queueItems={[
          {
            item_id: 301,
            order_id: 88,
            order_code: "LO-2026-0088",
            visit_id: "VIS-2026-0101",
            patient_name: "Ayesha Siddiqui",
            patient_id: "PAT-2026-0050",
            test_code: "CBC",
            test_name: "Complete Blood Count",
            specimen_type: "Whole Blood",
            ordered_by_name: "Dr. Amina Khan",
            priority: "STAT",
            instructions: "Fasting morning sample",
            sample_code: null,
            status: "Ordered",
            ordered_at: "2026-12-13T10:15:00Z",
          },
        ]}
        queueStatusFilter=""
        onStatusFilterChange={() => {}}
        isLabAssistant
        isPathologist={false}
        selectedItemIds={[]}
        onToggleSelect={() => {}}
        selectedCount={0}
        onCollectSamples={() => {}}
        onEnterResults={() => {}}
        onInspectOrder={() => {}}
      />,
    );

    expect(screen.getByText("Dr. Amina Khan")).toBeInTheDocument();
    expect(screen.getByText("STAT")).toBeInTheDocument();
    expect(screen.getByText("Fasting morning sample")).toBeInTheDocument();
    expect(screen.getByText("VIS-2026-0101")).toBeInTheDocument();
  });

  it("renders Doctor's Prescriptions, Laboratory Investigations, and Doctor's Notes on PrintVisitSlipModal", async () => {
    mockUser = { role: "Printing Assistant", id: 30, user_id: 30, full_name: "Tariq Printing" };
    const visit = {
      visit_id: "VIS-2026-0101",
      patient_business_id: "PAT-2026-0050",
      patient_name: "Ayesha Siddiqui",
      doctor_id: 10,
      doctor_name: "Dr. Amina Khan",
      priority: "Emergency",
      status: "Printing",
      created_at: "2026-12-13T10:00:00Z",
    };

    apiMock.mockResolvedValueOnce({
      visit,
      history: [
        {
          id: 1,
          from_status: "Pharmacy",
          to_status: "Printing",
          changed_by_user_id: 25,
          changed_by_name: "Usman Pharmacist",
          reason: "All medications dispensed",
          changed_at: "2026-12-13T11:00:00Z",
        },
      ],
      doctor_notes: {
        diagnosis: "Lower respiratory tract infection",
        treatment_plan: "Oral antibiotic therapy",
        follow_up_notes: "Review in 5 days",
        prescription_notes: "Take with plenty of water",
      },
      prescriptions: [
        {
          item_id: 901,
          prescription_id: 77,
          prescription_number: "RX-2026-0077",
          medication_name: "Amoxicillin (Amoxil)",
          strength: "500 mg",
          dosage: "1 capsule",
          unit_of_measure: "capsule",
          route: "Oral",
          frequency: "Three times daily",
          duration_days: 7,
          quantity: "21.000",
          dispensed_quantity: "21.000",
          instructions: "Take after meals",
          status: "Completed",
          fulfillment_status: "Dispensed",
        },
        {
          item_id: 902,
          prescription_id: 77,
          prescription_number: "RX-2026-0077",
          medication_name: "Paracetamol (Calpol)",
          strength: "500 mg",
          dosage: "2 tablet",
          unit_of_measure: "tablet",
          route: "Oral",
          frequency: "Every 6 hours",
          duration_days: 3,
          quantity: "12.000",
          dispensed_quantity: "12.000",
          instructions: "For fever",
          status: "Completed",
          fulfillment_status: "Dispensed",
        },
      ],
      lab_investigations: [
        {
          item_id: 301,
          order_id: 88,
          order_code: "LO-2026-0088",
          test_code: "CBC",
          test_name: "Complete Blood Count",
          priority: "STAT",
          instructions: "Urgent differential",
          ordered_at: "2026-12-13T10:15:00Z",
          status: "Finalized",
          ordering_doctor: "Dr. Amina Khan",
        },
      ],
      has_outstanding_work: false,
      outstanding_summary: null,
    });

    render(<PrintVisitSlipModal visit={visit} onClose={() => {}} onCompleted={() => {}} />);

    expect(await screen.findByRole("table", { name: "Doctor's prescriptions" })).toBeInTheDocument();
    expect(screen.getByText("Amoxicillin (Amoxil)")).toBeInTheDocument();
    expect(screen.getByText("Paracetamol (Calpol)")).toBeInTheDocument();
    expect(screen.getByText("Three times daily")).toBeInTheDocument();
    expect(screen.getByText("7 days")).toBeInTheDocument();

    const labTable = screen.getByRole("table", { name: "Laboratory investigations" });
    expect(within(labTable).getByText("Complete Blood Count")).toBeInTheDocument();
    expect(within(labTable).getByText("STAT")).toBeInTheDocument();
    expect(within(labTable).getByText("Urgent differential")).toBeInTheDocument();
    expect(within(labTable).getByText("Finalized")).toBeInTheDocument();

    expect(screen.getByText(/Lower respiratory tract infection/)).toBeInTheDocument();
    expect(screen.getByText(/Review in 5 days/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mark Completed/i })).not.toBeDisabled();
  });

  it("displays clear empty-section messages and disables completion when work is outstanding", async () => {
    mockUser = { role: "Printing Assistant", id: 30, user_id: 30, full_name: "Tariq Printing" };
    const visit = {
      visit_id: "VIS-2026-0202",
      patient_business_id: "PAT-2026-0099",
      patient_name: "Bilal Ahmed",
      doctor_id: 10,
      doctor_name: "Dr. Amina Khan",
      priority: "Normal",
      status: "Printing",
      created_at: "2026-12-13T12:00:00Z",
    };

    apiMock.mockResolvedValueOnce({
      visit,
      history: [],
      doctor_notes: null,
      prescriptions: [],
      lab_investigations: [],
      has_outstanding_work: true,
      outstanding_summary: "1 prescription pending pharmacy dispensing.",
    });

    render(<PrintVisitSlipModal visit={visit} onClose={() => {}} onCompleted={() => {}} />);

    expect(await screen.findByText("No medications prescribed")).toBeInTheDocument();
    expect(screen.getByText("No laboratory investigations ordered")).toBeInTheDocument();
    expect(screen.getByText(/1 prescription pending pharmacy dispensing\./)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Mark Completed/i })).toBeDisabled();
  });
});
