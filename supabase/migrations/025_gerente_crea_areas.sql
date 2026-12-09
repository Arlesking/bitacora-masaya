-- El gerente también agrega, activa y desactiva las áreas de su hotel (antes solo el Administrador).
-- Pedido de Andrew (9-dic-2026) para poder elegir más áreas responsables en Equipos.
-- Para deshacer: alter policy lider on areas using (mi_rol(hotel_id) = 'admin') with check (mi_rol(hotel_id) = 'admin');
alter policy lider on areas using (mi_rol(hotel_id) >= 'gerente') with check (mi_rol(hotel_id) >= 'gerente');
