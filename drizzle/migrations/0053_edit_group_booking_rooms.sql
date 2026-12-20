CREATE OR REPLACE FUNCTION public.edit_group_booking_rooms(p_booking_id uuid, p_payment jsonb, p_rooms jsonb, p_removed jsonb, p_products jsonb)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
 v_base public.bookings%rowtype; v_item jsonb; v_existing public.bookings%rowtype; v_id uuid; v_room uuid; v_variant uuid; v_rate numeric; v_duration numeric; v_date date; v_start time; v_end time; v_rates jsonb := '[]'; v_ids uuid[] := '{}'; v_removed_ids uuid[] := '{}'; v_count int; v_total numeric; v_product_total numeric; v_discount numeric; v_owner public.bookings%rowtype; v_membership_changed boolean;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Silakan login kembali.'; END IF;
 SELECT * INTO v_base FROM public.bookings WHERE id=p_booking_id;
 IF NOT FOUND OR v_base.booking_group_id IS NULL OR NOT public.has_permission(auth.uid(),'edit_bookings') OR NOT (public.is_super_admin(auth.uid()) OR public.has_store_access(auth.uid(),v_base.store_id)) THEN RAISE EXCEPTION 'Anda tidak memiliki akses mengubah booking ini.'; END IF;
 PERFORM id FROM public.bookings WHERE booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id ORDER BY id FOR UPDATE;
 IF jsonb_typeof(p_rooms) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rooms)=0 OR jsonb_array_length(p_rooms)>100 OR jsonb_typeof(p_removed) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Sisakan minimal satu kamar.'; END IF;
 v_membership_changed := jsonb_array_length(p_removed)>0 OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_rooms) x WHERE NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.id=(x->>'id')::uuid AND b.booking_group_id=v_base.booking_group_id));
 IF v_membership_changed AND EXISTS (SELECT 1 FROM public.doku_booking_attempts a JOIN public.bookings b ON b.id=a.booking_id WHERE b.booking_group_id=v_base.booking_group_id AND a.status='pending' AND a.superseded_at IS NULL AND a.expires_at>now()) THEN RAISE EXCEPTION 'Selesaikan atau tunggu QR pembayaran berakhir sebelum menambah atau menghapus kamar.'; END IF;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_removed) LOOP
  v_id := (v_item->>'id')::uuid;
  IF length(trim(coalesce(v_item->>'reason','')))=0 OR length(v_item->>'reason')>500 OR v_id=ANY(v_removed_ids) THEN RAISE EXCEPTION 'Alasan hapus kamar wajib diisi.'; END IF;
  SELECT * INTO v_existing FROM public.bookings WHERE id=v_id AND booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id;
  IF NOT FOUND OR v_existing.status IS DISTINCT FROM 'BO' THEN RAISE EXCEPTION 'Hanya kamar reservasi yang dapat dihapus dari grup.'; END IF;
  v_removed_ids := array_append(v_removed_ids,v_id);
 END LOOP;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_rooms) LOOP
  v_id := (v_item->>'id')::uuid; v_room := (v_item->>'room_id')::uuid; v_variant := nullif(v_item->>'variant_id','')::uuid; v_rate := (v_item->>'rate')::numeric;
  IF v_id IS NULL OR v_room IS NULL OR v_id=ANY(v_ids) OR v_id=ANY(v_removed_ids) OR v_rate IS NULL OR v_rate<0 THEN RAISE EXCEPTION 'Pilihan kamar atau harga tidak valid.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.rooms WHERE id=v_room AND store_id=v_base.store_id) OR (v_variant IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.room_variants WHERE id=v_variant AND room_id=v_room)) THEN RAISE EXCEPTION 'Kamar atau varian tidak sesuai outlet.'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_rooms) other WHERE other->>'room_id'=v_item->>'room_id' AND other->>'id'<>v_item->>'id') THEN RAISE EXCEPTION 'Kamar tidak boleh dipilih dua kali.'; END IF;
  SELECT * INTO v_existing FROM public.bookings WHERE id=v_id;
  IF FOUND AND (v_existing.booking_group_id IS DISTINCT FROM v_base.booking_group_id OR v_existing.store_id IS DISTINCT FROM v_base.store_id OR v_existing.status='BATAL') THEN RAISE EXCEPTION 'Kamar tidak termasuk booking ini.'; END IF;
  IF FOUND THEN
   v_date := v_existing.date; v_duration := v_existing.duration; v_start := v_existing.start_time; v_end := v_existing.end_time;
   IF v_existing.status IN ('CI','CO') AND v_existing.room_id<>v_room THEN RAISE EXCEPTION 'Kamar yang sudah check-in/out tidak dapat dipindah.'; END IF;
  ELSE
   v_date := v_base.date; v_duration := v_base.duration; v_start := v_base.start_time; v_end := v_base.end_time;
  END IF;
  PERFORM id FROM public.rooms WHERE id=v_room FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.bookings b WHERE b.room_id=v_room AND b.store_id=v_base.store_id AND b.status IN ('BO','CI') AND b.booking_group_id IS DISTINCT FROM v_base.booking_group_id AND tsrange(b.date+b.start_time,CASE WHEN b.duration>=1 THEN b.date+b.end_time + b.duration * interval '1 day' ELSE b.date+b.end_time+CASE WHEN b.end_time<=b.start_time THEN interval '1 day' ELSE interval '0' END END,'[)') && tsrange(v_date+v_start,CASE WHEN v_duration>=1 THEN v_date+v_end+v_duration*interval '1 day' ELSE v_date+v_end+CASE WHEN v_end<=v_start THEN interval '1 day' ELSE interval '0' END END,'[)')) THEN RAISE EXCEPTION 'Kamar sudah dibooking pada tanggal tersebut.'; END IF;
  IF EXISTS(SELECT 1 FROM public.bookings WHERE id=v_id) THEN
   UPDATE public.bookings SET room_id=v_room,variant_id=v_variant,variant_price_override=v_rate WHERE id=v_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Kamar gagal diperbarui.'; END IF;
  ELSE
   INSERT INTO public.bookings(id,booking_group_id,store_id,room_id,variant_id,variant_price_override,customer_name,phone,reference_no,date,start_time,end_time,duration,price,created_by,status,ota_source,ota_booking_id,note)
   VALUES(v_id,v_base.booking_group_id,v_base.store_id,v_room,v_variant,v_rate,v_base.customer_name,v_base.phone,'-',v_date,v_start,v_end,v_duration,0,auth.uid(),'BO',v_base.ota_source,v_base.ota_booking_id,v_base.note);
  END IF;
  v_ids := array_append(v_ids,v_id);
  v_rates := v_rates || jsonb_build_array(jsonb_build_object('id',v_id,'rate',v_rate));
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.bookings WHERE booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id AND status IS DISTINCT FROM 'BATAL' AND NOT(id=ANY(v_ids)) AND NOT(id=ANY(v_removed_ids))) THEN RAISE EXCEPTION 'Data kamar berubah. Tutup lalu buka kembali booking.'; END IF;
 FOR v_item IN SELECT value FROM jsonb_array_elements(p_removed) LOOP
  UPDATE public.bookings SET status='BATAL',note=concat_ws(E'\n\n',note,'Alasan pembatalan: '||trim(v_item->>'reason')) WHERE id=(v_item->>'id')::uuid AND booking_group_id=v_base.booking_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Kamar gagal dihapus.'; END IF;
 END LOOP;
 SELECT count(*) INTO v_count FROM public.bookings WHERE booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id;
 IF v_count<2 THEN RAISE EXCEPTION 'Booking grup tidak lengkap.'; END IF;
 PERFORM public.update_shared_booking_billing(p_booking_id,p_payment,v_rates,p_products);
 SELECT * INTO v_owner FROM public.bookings WHERE booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id ORDER BY (CASE WHEN payment_proof_url IS NOT NULL THEN 8 ELSE 0 END+CASE WHEN payment_method IS NOT NULL THEN 4 ELSE 0 END+CASE WHEN price>0 THEN 2 ELSE 0 END+CASE WHEN discount_value>0 THEN 1 ELSE 0 END) DESC,id LIMIT 1;
 SELECT coalesce(sum(CASE WHEN ota_source IS NOT NULL OR ota_booking_id IS NOT NULL THEN coalesce(variant_price_override*duration,price) ELSE coalesce(variant_price_override * CASE WHEN booking_duration_type IN ('months','weeks') THEN coalesce(booking_duration_value,1) ELSE duration END,price) END),0) INTO v_total FROM public.bookings WHERE booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id AND status IS DISTINCT FROM 'BATAL';
 SELECT coalesce(sum(subtotal),0) INTO v_product_total FROM public.booking_products WHERE booking_id IN (SELECT id FROM public.bookings WHERE booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id);
 v_discount := CASE WHEN v_owner.discount_type IN ('percent','percentage') THEN round((CASE WHEN v_owner.discount_applies_to='product' THEN v_product_total WHEN v_owner.discount_applies_to='all' THEN v_total+v_product_total ELSE v_total END)*coalesce(v_owner.discount_value,0)/100) ELSE coalesce(v_owner.discount_value,0) END;
 UPDATE public.bookings SET payment_status=CASE WHEN coalesce(v_owner.price,0)+CASE WHEN v_owner.dual_payment THEN coalesce(v_owner.price_2,0) ELSE 0 END>=greatest(0,v_total+v_product_total-v_discount) THEN 'lunas' ELSE 'belum_lunas' END WHERE booking_group_id=v_base.booking_group_id AND store_id=v_base.store_id;
END $$;
REVOKE ALL ON FUNCTION public.edit_group_booking_rooms(uuid,jsonb,jsonb,jsonb,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.edit_group_booking_rooms(uuid,jsonb,jsonb,jsonb,jsonb) TO authenticated;