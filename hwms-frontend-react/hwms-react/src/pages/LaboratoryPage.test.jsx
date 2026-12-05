import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.fn(() => Promise.resolve([]));
const fetchAllMock = vi.fn(() => Promise.resolve([]));

vi.mock("../api/client", () => ({
  api: (...args) => apiMock(...args),
  fetchAll: (...args) => fetchAllMock(...args),
  buildQuery: () => "",
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: { role: "Doctor", user_id: 1, full_name: "Dr Test" } }),
}));

vi.mock("../components/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));

vi.mock("../components/AppShell", () => ({
  default: ({ children }) => <>{children}</>,
}));

import LaboratoryPage from "./LaboratoryPage";

const visits = [
  { visit_id: "V-1", patient_name: "Ali", patient_business_id: "P-1", status: "Lab Tests", priority: "Normal", created_at: "2024-01-01T00:00:00Z" },
  { visit_id: "V-2", patient_name: "Sara", patient_business_id: "P-2", status: "Lab Tests", priority: "Normal", created_at: "2024-01-02T00:00:00Z" },
];

describe("LaboratoryPage — doctor data fetching", () => {
  beforeEach(() => {
    apiMock.mockClear();
    fetchAllMock.mockClear();
    fetchAllMock.mockImplementation(() => Promise.resolve(visits));
    apiMock.mockImplementation(() => Promise.resolve([]));
  });

  it("loads visits once and fetches orders/reports only for the selected visit", async () => {
    render(<LaboratoryPage />);

    // Initial load: one fetchAll for visits + corrections request.
    await waitFor(() => expect(fetchAllMock).toHaveBeenCalledWith("/visits"));
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith("/laboratory/visits/V-1/orders"),
    );
    expect(apiMock).toHaveBeenCalledWith("/laboratory/visits/V-1/reports");

    const select = screen.getByLabelText("Select visit");
    fireEvent.change(select, { target: { value: "V-2" } });

    // Changing the visit must NOT reload the full dataset.
    await waitFor(() =>
      expect(apiMock).toHaveBeenCalledWith("/laboratory/visits/V-2/orders"),
    );
    expect(apiMock).toHaveBeenCalledWith("/laboratory/visits/V-2/reports");
    expect(fetchAllMock).toHaveBeenCalledTimes(1);
    expect(apiMock.mock.calls.filter(([p]) => String(p).includes("/laboratory/corrections"))).toHaveLength(1);
  });

  it("does not refetch unrelated datasets when the doctor switches visits", async () => {
    render(<LaboratoryPage />);
    await waitFor(() => expect(screen.getByLabelText("Select visit")).toBeInTheDocument());
    await waitFor(() => expect(fetchAllMock).toHaveBeenCalledTimes(1));

    const callsBefore = apiMock.mock.calls.length;
    fireEvent.change(screen.getByLabelText("Select visit"), { target: { value: "V-2" } });
    await waitFor(() =>
      expect(apiMock.mock.calls.length).toBeGreaterThan(callsBefore),
    );

    // Only the two visit-scoped requests should have been added.
    const newCalls = apiMock.mock.calls.slice(callsBefore).map(([p]) => p);
    expect(newCalls.sort()).toEqual([
      "/laboratory/visits/V-2/orders",
      "/laboratory/visits/V-2/reports",
    ].sort());
    expect(fetchAllMock).toHaveBeenCalledTimes(1);
  });
});
