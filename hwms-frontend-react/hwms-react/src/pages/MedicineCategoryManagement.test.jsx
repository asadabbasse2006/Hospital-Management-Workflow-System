import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.fn();
const fetchAllMock = vi.fn();
const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();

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
  useAuth: () => ({
    user: { role: "Admin", id: 1, user_id: 1, full_name: "Pharmacy Admin", username: "admin" },
  }),
}));

vi.mock("../components/Toast", () => ({
  useToast: () => ({ success: toastSuccessMock, info: vi.fn(), error: toastErrorMock }),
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

import PharmacyPage, { MedicineModal } from "./PharmacyPage";

const sampleCategories = [
  {
    id: 1,
    name: "Analgesics",
    description: "Pain relief and fever medicines.",
    is_active: true,
    created_at: "2026-12-14T00:00:00Z",
    updated_at: "2026-12-14T00:00:00Z",
  },
  {
    id: 2,
    name: "Antibiotics",
    description: "Medicines used to treat bacterial infections.",
    is_active: true,
    created_at: "2026-12-14T00:00:00Z",
    updated_at: "2026-12-14T00:00:00Z",
  },
  {
    id: 3,
    name: "Legacy Tonics",
    description: "Retired historical category.",
    is_active: false,
    created_at: "2026-12-14T00:00:00Z",
    updated_at: "2026-12-14T00:00:00Z",
  },
];

const sampleMedicines = [
  {
    id: 11,
    medicine_code: "MED-001",
    generic_name: "Paracetamol",
    brand_name: "Panadol",
    category_id: 1,
    category_name: "Analgesics",
    strength: "500 mg",
    dosage_form: "Tablet",
    unit_of_measure: "Tablet",
    selling_price: "15.00",
    reorder_level: 20,
    requires_prescription: false,
    is_active: true,
  },
  {
    id: 12,
    medicine_code: "MED-002",
    generic_name: "Amoxicillin",
    brand_name: "Amoxil",
    category_id: 2,
    category_name: "Antibiotics",
    strength: "500 mg",
    dosage_form: "Capsule",
    unit_of_measure: "Capsule",
    selling_price: "30.00",
    reorder_level: 15,
    requires_prescription: true,
    is_active: true,
  },
  {
    id: 13,
    medicine_code: "MED-003",
    generic_name: "Herbal Elixir",
    brand_name: null,
    category_id: 3,
    category_name: "Legacy Tonics",
    strength: "100 ml",
    dosage_form: "Syrup",
    unit_of_measure: "Bottle",
    selling_price: "40.00",
    reorder_level: 5,
    requires_prescription: false,
    is_active: true,
  },
];

describe("Medicine Category Management & Add Medicine Modal Integration", () => {
  beforeEach(() => {
    apiMock.mockReset();
    fetchAllMock.mockReset();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
  });

  it("fetches active categories dynamically in MedicineModal, validates required selection, and submits category_id", async () => {
    let resolveCats;
    const pendingPromise = new Promise((resolve) => {
      resolveCats = resolve;
    });

    apiMock.mockImplementation((path, opts) => {
      if (path === "/pharmacy/medicines/categories" && !opts) return pendingPromise;
      if (path === "/pharmacy/medicines" && opts?.method === "POST") {
        return Promise.resolve({ id: 99, ...opts.body });
      }
      return Promise.resolve([]);
    });

    const onSaved = vi.fn();
    render(<MedicineModal medicine={null} categories={[]} onClose={() => {}} onSaved={onSaved} />);

    // Shows loading indicator while categories are being fetched
    expect(screen.getByText("Loading categories from pharmacy catalog...")).toBeInTheDocument();
    expect(screen.getByLabelText(/Category/i)).toBeDisabled();

    // Resolve active categories
    resolveCats(sampleCategories.filter((c) => c.is_active));

    const categorySelect = await screen.findByLabelText(/Category/i);
    await waitFor(() => expect(categorySelect).not.toBeDisabled());
    expect(within(categorySelect).getByRole("option", { name: "Analgesics" })).toBeInTheDocument();
    expect(within(categorySelect).getByRole("option", { name: "Antibiotics" })).toBeInTheDocument();
    expect(within(categorySelect).queryByRole("option", { name: /Legacy Tonics/ })).not.toBeInTheDocument();

    // Fill fields WITHOUT selecting category -> required validation error
    fireEvent.change(screen.getByLabelText(/Medicine code/i), { target: { value: "MED-NEW-01" } });
    fireEvent.change(screen.getByLabelText(/Generic name/i), { target: { value: "Azithromycin" } });
    fireEvent.change(screen.getByLabelText(/Dosage form/i), { target: { value: "Tablet" } });
    fireEvent.change(screen.getByLabelText(/Unit of measure/i), { target: { value: "Tablet" } });

    await userEvent.click(screen.getByRole("button", { name: /Save Medicine/i }));
    expect(await screen.findByText("Select a category.")).toBeInTheDocument();

    // Select Antibiotics (id=2) and submit
    fireEvent.change(categorySelect, { target: { value: "2" } });
    await userEvent.click(screen.getByRole("button", { name: /Save Medicine/i }));

    await waitFor(() => {
      const postCall = apiMock.mock.calls.find(
        ([p, o]) => p === "/pharmacy/medicines" && o?.method === "POST",
      );
      expect(postCall).toBeTruthy();
      expect(postCall[1].body).toMatchObject({
        medicine_code: "MED-NEW-01",
        generic_name: "Azithromycin",
        category_id: 2,
        dosage_form: "Tablet",
        unit_of_measure: "Tablet",
      });
      expect(onSaved).toHaveBeenCalledWith("Medicine added.");
    });
  });

  it("handles empty and failed category API responses gracefully in MedicineModal with Retry", async () => {
    // 1. Empty response
    apiMock.mockResolvedValueOnce([]);
    const { unmount } = render(
      <MedicineModal medicine={null} categories={[]} onClose={() => {}} onSaved={() => {}} />,
    );

    expect(
      await screen.findByText(/No active medicine categories are available/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save Medicine/i })).toBeDisabled();
    unmount();

    // 2. Failed API response + Retry succeeds
    apiMock
      .mockRejectedValueOnce(new Error("Database temporarily unavailable"))
      .mockResolvedValueOnce([sampleCategories[0]]);

    render(<MedicineModal medicine={null} categories={[]} onClose={() => {}} onSaved={() => {}} />);

    expect(
      await screen.findByText(/Failed to load categories: Database temporarily unavailable/i),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Retry/i }));
    await waitFor(() =>
      expect(within(screen.getByLabelText(/Category/i)).getByRole("option", { name: "Analgesics" })).toBeInTheDocument(),
    );
  });

  it("supports searching, creating, editing, deactivating, and activating categories in PharmacyPage", async () => {
    fetchAllMock.mockResolvedValue([]);
    apiMock.mockImplementation((path, opts) => {
      if (path === "/pharmacy/medicines?include_inactive=true") return Promise.resolve(sampleMedicines);
      if (path === "/pharmacy/medicines/categories?include_inactive=true") return Promise.resolve(sampleCategories);
      if (path === "/pharmacy/medicines/categories" && opts?.method === "POST") {
        return Promise.resolve({ id: 50, is_active: true, ...opts.body });
      }
      if (path === "/pharmacy/medicines/categories/1" && opts?.method === "PUT") {
        return Promise.resolve({ ...sampleCategories[0], ...opts.body });
      }
      if (path === "/pharmacy/medicines/categories/2" && opts?.method === "DELETE") {
        return Promise.resolve({ ...sampleCategories[1], is_active: false });
      }
      if (path === "/pharmacy/medicines/categories/3" && opts?.method === "PUT") {
        return Promise.resolve({ ...sampleCategories[2], is_active: true });
      }
      return Promise.resolve([]);
    });

    render(<PharmacyPage />);

    // Switch to dedicated Medicine Categories tab
    const catTab = await screen.findByRole("tab", { name: /Medicine Categories/i });
    await userEvent.click(catTab);

    const catTable = await screen.findByRole("table", { name: "Medicine categories" });
    expect(within(catTable).getByText("Analgesics")).toBeInTheDocument();
    expect(within(catTable).getByText("Pain relief and fever medicines.")).toBeInTheDocument();
    expect(within(catTable).getByText("Antibiotics")).toBeInTheDocument();
    expect(within(catTable).getByText("Legacy Tonics")).toBeInTheDocument();

    // Search categories by name
    const searchInput = screen.getByLabelText("Search medicine categories");
    fireEvent.change(searchInput, { target: { value: "Antibio" } });
    expect(within(catTable).getByText("Antibiotics")).toBeInTheDocument();
    expect(within(catTable).queryByText("Analgesics")).not.toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: "" } });

    // Create a new category
    await userEvent.click(screen.getByRole("button", { name: /Add Category/i }));
    const addDialog = screen.getByRole("dialog", { name: "Add Medicine Category" });
    fireEvent.change(within(addDialog).getByLabelText(/Category name/i), {
      target: { value: "Electrolytes" },
    });
    fireEvent.change(within(addDialog).getByLabelText(/Description/i), {
      target: { value: "Electrolyte replacement products." },
    });
    await userEvent.click(within(addDialog).getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      const postCall = apiMock.mock.calls.find(
        ([p, o]) => p === "/pharmacy/medicines/categories" && o?.method === "POST",
      );
      expect(postCall).toBeTruthy();
      expect(postCall[1].body).toEqual({
        name: "Electrolytes",
        description: "Electrolyte replacement products.",
      });
    });

    // Edit Analgesics via PUT
    await userEvent.click(await screen.findByRole("button", { name: "Edit category Analgesics" }));
    const editDialog = screen.getByRole("dialog", { name: "Edit Category Analgesics" });
    fireEvent.change(within(editDialog).getByLabelText(/Description/i), {
      target: { value: "Pain and fever management." },
    });
    await userEvent.click(within(editDialog).getByRole("button", { name: /^Save$/i }));

    await waitFor(() => {
      const putCall = apiMock.mock.calls.find(
        ([p, o]) => p === "/pharmacy/medicines/categories/1" && o?.method === "PUT",
      );
      expect(putCall).toBeTruthy();
      expect(putCall[1].body).toMatchObject({
        name: "Analgesics",
        description: "Pain and fever management.",
        is_active: true,
      });
    });

    // Deactivate Antibiotics with confirmation dialog -> DELETE
    await userEvent.click(await screen.findByRole("button", { name: "Deactivate category Antibiotics" }));
    const deactDialog = screen.getByRole("dialog", { name: /Deactivate "Antibiotics"\?/i });
    await userEvent.click(within(deactDialog).getByRole("button", { name: "Deactivate Category" }));

    await waitFor(() => {
      const delCall = apiMock.mock.calls.find(
        ([p, o]) => p === "/pharmacy/medicines/categories/2" && o?.method === "DELETE",
      );
      expect(delCall).toBeTruthy();
    });

    // Activate Legacy Tonics with confirmation dialog -> PUT { is_active: true }
    await userEvent.click(await screen.findByRole("button", { name: "Activate category Legacy Tonics" }));
    const actDialog = screen.getByRole("dialog", { name: /Activate "Legacy Tonics"\?/i });
    await userEvent.click(within(actDialog).getByRole("button", { name: "Activate Category" }));

    await waitFor(() => {
      const actCall = apiMock.mock.calls.find(
        ([p, o]) => p === "/pharmacy/medicines/categories/3" && o?.method === "PUT",
      );
      expect(actCall).toBeTruthy();
      expect(actCall[1].body).toEqual({ is_active: true });
    });
  });

  it("displays category names on medicines, filters and searches by category, and preserves inactive historical categories", async () => {
    fetchAllMock.mockResolvedValue([]);
    apiMock.mockImplementation((path) => {
      if (path === "/pharmacy/medicines?include_inactive=true") return Promise.resolve(sampleMedicines);
      if (path === "/pharmacy/medicines/categories?include_inactive=true") return Promise.resolve(sampleCategories);
      if (path === "/pharmacy/medicines/categories") {
        return Promise.resolve(sampleCategories.filter((c) => c.is_active));
      }
      return Promise.resolve([]);
    });

    render(<PharmacyPage />);

    // Open Medicines tab
    await userEvent.click(await screen.findByRole("tab", { name: /^Medicines/i }));

    const medTable = await screen.findByRole("table", { name: "Pharmacy medicines catalog" });
    expect(within(medTable).getByText("Analgesics")).toBeInTheDocument();
    expect(within(medTable).getByText("Antibiotics")).toBeInTheDocument();
    expect(within(medTable).getByText("Legacy Tonics")).toBeInTheDocument();
    expect(within(medTable).getByText("Inactive category")).toBeInTheDocument();

    // Filter medicines by Category dropdown (Antibiotics = id 2)
    fireEvent.change(screen.getByLabelText("Filter medicines by category"), {
      target: { value: "2" },
    });
    expect(within(medTable).getByText("Amoxicillin")).toBeInTheDocument();
    expect(within(medTable).queryByText("Paracetamol")).not.toBeInTheDocument();

    // Reset dropdown filter and search medicines by category name ("Analgesics")
    fireEvent.change(screen.getByLabelText("Filter medicines by category"), {
      target: { value: "" },
    });
    fireEvent.change(screen.getByLabelText("Search medicines"), {
      target: { value: "Analgesics" },
    });
    expect(within(medTable).getByText("Paracetamol")).toBeInTheDocument();
    expect(within(medTable).queryByText("Amoxicillin")).not.toBeInTheDocument();

    // Clear search and open Edit modal for historical medicine linked to inactive category (MED-003)
    fireEvent.change(screen.getByLabelText("Search medicines"), {
      target: { value: "" },
    });
    await userEvent.click(screen.getByRole("button", { name: "Edit medicine MED-003" }));
    const editDialog = screen.getByRole("dialog", { name: "Edit MED-003" });
    const catSelect = await within(editDialog).findByLabelText(/Category/i);
    await waitFor(() => expect(catSelect).not.toBeDisabled());
    expect(catSelect).toHaveValue("3");
    expect(within(catSelect).getByRole("option", { name: "Legacy Tonics (Inactive)" })).toBeInTheDocument();
  });
});
