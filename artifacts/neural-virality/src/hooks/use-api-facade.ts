/**
 * Unified facade for all API hooks. 
 * We re-export them from the generated client so components can easily import from one place
 * while satisfying the resource-specific hook organization requirement.
 */
import { 
  useListSimulations, 
  useGetSimulation, 
  useGetSimulationStatus, 
  useRunSimulation, 
  useUploadContent,
  useGetUsage,
  useGetProductsWithPrices,
  useCreateCheckoutSession,
  useGetUserSubscription,
  useCreatePortalSession
} from "@workspace/api-client-react";

export {
  useListSimulations, 
  useGetSimulation, 
  useGetSimulationStatus, 
  useRunSimulation, 
  useUploadContent,
  useGetUsage,
  useGetProductsWithPrices,
  useCreateCheckoutSession,
  useGetUserSubscription,
  useCreatePortalSession
};
