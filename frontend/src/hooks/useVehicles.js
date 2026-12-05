import { useEffect, useState } from "react";
import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { scheduleAtNextLocalMidnight } from "../lib/schedule";

// Carga la flota desde Supabase. Si onlyAvailable es true, solo trae vehículos disponibles.
export const useVehicles = ({ onlyAvailable = false } = {}) => {
  const [vehicles, setVehicles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const load = async () => {
      if (!isSupabaseConfigured) {
        if (active) {
          setError("La base de datos aún no está configurada.");
          setLoading(false);
        }
        return;
      }

      const query = supabase
        .from("vehicles")
        .select("*")
        .order("featured", { ascending: false })
        .order("created_at", { ascending: false });
      const [{ data, error: queryError }, { data: availability, error: availabilityError }] =
        await Promise.all([
          query,
          supabase.rpc("get_vehicle_availability"),
        ]);
      if (!active) return;

      if (queryError) {
        setError(queryError.message);
      } else if (availabilityError) {
        setError(`No se pudo calcular la disponibilidad de la flota: ${availabilityError.message}`);
      } else {
        const statusByVehicle = new Map(
          (availability || []).map((item) => [item.vehicle_id, item.status])
        );
        const currentVehicles = (data || []).map((vehicle) => ({
          ...vehicle,
          status: statusByVehicle.get(vehicle.id) || vehicle.status,
        }));
        setVehicles(
          onlyAvailable
            ? currentVehicles.filter((vehicle) => vehicle.status === "disponible")
            : currentVehicles
        );
      }
      setLoading(false);
    };

    load();
    const cancelDailyRefresh = scheduleAtNextLocalMidnight(load);
    return () => {
      active = false;
      cancelDailyRefresh();
    };
  }, [onlyAvailable]);

  return { vehicles, loading, error };
};
