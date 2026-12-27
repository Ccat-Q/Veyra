    location = /veyra { return 308 /veyra/; }
    location ^~ /veyra/ {
      proxy_pass http://127.0.0.1:19084;
      proxy_set_header Host $host;
      proxy_set_header X-Forwarded-Proto https;
      proxy_set_header Connection "";
      proxy_set_header Authorization "";
      proxy_http_version 1.1;
      proxy_buffering off;
      proxy_cache off;
      proxy_read_timeout 75s;
      client_max_body_size 272k;
      client_body_buffer_size 272k;
      add_header X-Accel-Buffering no always;
    }
